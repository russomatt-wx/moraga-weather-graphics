"""GitHub REST adapter. send(method, path, body) returns JSON or raises.
Requires a trusted authenticated host. Never supply a retrying write transport.
"""
import base64
import json
import re
from urllib.parse import quote

from snapshot import digest, retry, stamp, ROOT, CODE, GUIDE, INPUT, RESULT
from state import require, Blocked, PACIFIC

REPO = 'russomatt-wx/moraga-weather-graphics'
BRANCH = 'chatgpt-outlooks'
FILE = 'weather-outlooks.json'
PREFIX = '/repos/' + REPO


class Github:
    def __init__(self, send, raw, *, allow_write=False):
        self.allow_write = allow_write
        self.raw = raw
        self.send = send

    def read(self, path):
        return self.send('GET', PREFIX + path, None)

    def head(self, branch):
        return self.read('/git/ref/heads/' + quote(branch, safe=''))['object']['sha']

    def blob(self, ref, path):
        f = self.read('/contents/' + quote(path) + '?ref=' + quote(ref, safe=''))
        require(f['type'] == 'file' and f['encoding'] == 'base64', 'bad contents response')
        return f['sha'], base64.b64decode(''.join(f['content'].split()), validate=True)

    def get(self, ref, path):
        return self.blob(ref, path)[1]

    def current(self):
        head = self.head(BRANCH)
        sha, content = self.blob(head, FILE)
        return head, sha, content

    def replace(self, body, sha, slot):
        require(self.allow_write is True, 'GitHub publication disabled')
        result = self.send('PUT', PREFIX + '/contents/' + FILE, {
            'message': 'Diablo Weather Labs ' + slot, 'branch': BRANCH, 'sha': sha,
            'content': base64.b64encode(body).decode('ascii')})
        return result['commit']['sha']

    def inspect(self, sha, base, body):
        require(re.fullmatch('[0-9a-f]{40}', sha), 'invalid commit')
        commit = self.read('/commits/' + sha)
        require(commit['sha'] == sha and [p['sha'] for p in commit['parents']] == [base]
                and [f['filename'] for f in commit['files']] == [FILE]
                and commit['files'][0]['status'] == 'modified', 'unexpected commit diff')
        require(self.get(sha, FILE) == body, 'committed content mismatch')
        return 'https://github.com/' + REPO + '/commit/' + sha


def deliver(state, job, body, report, source, target, clock, sleep, window):
    slot, pkg = job['slot'], job['data']['package']
    read = lambda fn: retry(fn, 'verification', sleep)
    current, blob, old = read(target.current)
    intent = state.read(slot, 'intent')
    if intent is None:
        previous = json.loads(old)
        require(stamp(previous['generated_at']) < stamp(report['generated_at'])
                and stamp(previous['forecast_package_generated_at']) <= stamp(pkg['generated_at']),
                'newer or competing file')
        require((previous.get('edition'), stamp(previous['generated_at']).astimezone(
            PACIFIC).date().isoformat()) != (slot.split('/')[1], slot[:10]), 'edition exists')
        intent = dict(base=current, blob=blob, hash=digest(body))
        main = read(lambda: source.head('main'))
        if main != job['data']['main']:
            for filename in (*CODE, GUIDE, INPUT, RESULT):
                remote = read(lambda: source.get(main, filename))
                require(remote == (ROOT / filename).read_bytes(), 'editorial input changed: ' + filename)
        # Publication must still describe the current forecast, even if only
        # the branch's check report has changed.
        tip = read(lambda: source.head('forecast-package'))
        require(json.loads(read(lambda: source.get(tip, 'index.json')))['generated_at']
                == pkg['generated_at'], 'new forecast available')
        require(read(target.current) == (current, blob, old), 'destination moved')
        window(clock, slot, pkg)
        state.save(slot, 'intent', intent)
        window(clock, slot, pkg)
        try:
            commit = target.replace(body, blob, slot)
        except Exception as error:
            # Do not retry a possibly successful write, including after restart.
            state.save(slot, 'write_error', type(error).__name__)
            commit = None
        if commit:
            state.save(slot, 'receipt', commit)
    require(intent['hash'] == digest(body), 'different output already staged')
    sha, _, content = read(target.current)
    require(content == body and sha == state.read(slot, 'receipt', sha),
            'write unconfirmed; do not resubmit: ' + state.read(slot, 'write_error', 'inspect branch'))
    link = read(lambda: target.inspect(sha, intent['base'], body))
    state.save(slot, 'receipt', sha)
    report = dict(report, commit=link, git_verified=True, status='awaiting delivery')
    state.save(slot, 'report', report)
    for attempt in range(3):
        try:
            result = verify_delivery(report, json.loads(body), source, target.raw)
            state.save(slot, 'report', result)
            return result
        except (Blocked, OSError, ValueError, KeyError) as exc:
            if attempt == 2:
                pending = dict(report, reason=str(exc)[:240])
                state.save(slot, 'report', pending)
                return pending
            sleep(15 * (attempt+1))


def verify_delivery(report, file, source, public_bytes):
    # A later, read-only poll may repeat this even outside the publishing window.
    require(digest(public_bytes()) == report['sha256'], 'public feed pending or mismatched')
    latest = source.head('forecast-package')
    check = json.loads(source.get(latest, 'outlook-check.json'))
    n = len(file['outlooks'])
    require(stamp(check['checked_at']) >= stamp(file['generated_at'])
            and check['file_read'] and check['file_generated_at'] == file['generated_at']
            and check['forecast_package_used'] == file['forecast_package_generated_at']
            and check['accepted'] == check['attire']['accepted'] == n == report['count']
            and set(check['missing']) == set(report['unavailable'])
            and not any([check.get('error'), check['unknown_keys'], check['rejected'],
                         check['attire']['rejected'], check['repeated_text']]),
            'ingestion pending or rejected')
    return dict(report, status='feed verified', notes=check['notes'], checked_at=check['checked_at'])
