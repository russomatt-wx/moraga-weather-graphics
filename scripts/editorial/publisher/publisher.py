"""Restartable morning/evening writer. No scheduler, keys or automatic live entry point."""
import json
import subprocess
import time
from datetime import timezone
from pathlib import Path

from snapshot import ROOT, digest, edition_at, encode, fresh, snapshot, stamp, validator
from state import PACIFIC, Blocked, locked, require
from writer import plan, ask, parse, request_for, Temporary

HERE = Path(__file__).resolve().parent
WINDOW = 90  # minutes after scheduled time, including retries


def window(clock, slot, pkg):
    now = clock().astimezone(PACIFIC)
    fresh(pkg, now)
    minute = now.hour * 60 + now.minute
    start = 330 if slot.endswith('/morning') else 1005
    require(edition_at(now)[0] == slot and 0 <= minute-start < WINDOW, 'outside edition window')


def assemble(data, rows, slot, now):
    return dict(schema_version=1, generated_at=now.astimezone(timezone.utc).isoformat(
        timespec='seconds').replace('+00:00','Z'),
        forecast_package_generated_at=data['package']['generated_at'],
        edition=slot.split('/')[1], outlooks=rows)


def review(data, file, wear, final=False):
    pkg = data['package']
    rows = file['outlooks']
    require(rows.keys() <= pkg['locations'].keys(), 'unknown keys')
    if final:
        require(rows.keys() == pkg['locations'].keys(), 'partial edition')
    validator(data['schema']).validate(file)
    require(file['forecast_package_generated_at'] == pkg['generated_at'], 'package timestamp')
    # Keep accepted rows ahead of pending rows in the validator. The canonical
    # sorted encoding is for the final artifact, never for assigning repair blame.
    result = subprocess.run(['node', str(HERE/'editorial.js')], input=json.dumps(
        dict(pkg=pkg, file=file, wearDate=wear, final=final), allow_nan=False).encode(), capture_output=True, timeout=30)
    require(result.returncode == 0, 'editorial checker failed: ' + result.stderr.decode()[:200])
    return json.loads(result.stdout)


def checked_entries(data, pending, answer, done, slot, wear, now):
    errors = {}
    if not isinstance(answer, dict) or answer.keys() - set(pending):
        return {k: ['Unexpected batch keys'] for k in pending}
    candidate = dict(done)
    schema = validator(data['schema'])
    for k in pending:
        entry = answer.get(k)
        if not isinstance(entry, dict) or set(entry) != {'headline', 'full_narrative', 'attire'}:
            errors[k] = ['Missing entry or unexpected fields']
            continue
        problem = next(schema.iter_errors(assemble(data, {k: entry}, slot, now)), None)
        if problem:
            errors[k] = [problem.json_path + ': ' + problem.message[:140]]
        else:
            candidate[k] = entry
    notes = review(data, assemble(data, candidate, slot, now), wear)
    require(notes.keys() <= set(pending), 'saved entries failed revalidation')
    for k in pending:
        if k in notes:
            errors[k] = notes[k]
        if k not in errors:
            done[k] = candidate[k]
    return errors


def generate(state, job, writers, clock, sleep=time.sleep):
    data, slot, wear = job['data'], job['slot'], job['wear']
    pkg = data['package']
    done = state.read(slot, 'done', {})
    issues = state.read(slot, 'issues', {})
    def remaining(group):
        return [k for k in group if k not in done and state.read(slot, 'tries/'+k, 0) < 3]

    def prompt_for(keys):
        return request_for(data, keys, slot.split('/')[1],
                           clock().astimezone(PACIFIC), wear, issues)

    # Do not start a paid pass that cannot cover all remaining groups.
    # Individual requests (including repairs) must still reserve before sending.
    writers = plan(writers, state, slot, ((prompt_for(keys),len(keys))
                   for keys in map(remaining, data['parts']) if keys))
    # Finish other groups even if one is awaiting repair. Each retry includes
    # just the failed keys. Counters survive a killed worker.
    for group in data['parts']:
        while True:
            keys = remaining(group)
            if not keys:
                break
            window(clock, slot, pkg)
            prompt = prompt_for(keys)
            try:
                raw = ask(writers, state, slot, prompt, len(keys), clock, sleep, keys)
                answer = parse(raw)
            except (Temporary, ValueError) as exc:
                issues.update({k: [type(exc).__name__ + ': supply valid JSON'] for k in keys})
            else:
                issues.update(checked_entries(data, keys, answer, done, slot, wear, clock()))
            state.save(slot, 'done', done)
            issues = {k: v for k,v in issues.items() if k not in done}
            state.save(slot, 'issues', issues)
            if any(k not in done for k in keys):
                n = max(state.read(slot, 'tries/'+k) for k in keys)
                if n < 3:
                    sleep(2 ** n)
    require(done.keys() == pkg['locations'].keys(),
            f'{len(done)}/{len(pkg["locations"])} validated; see local issues for {sorted(issues)}')
    return done


def run(path, source, writers, clock, *, target=None, sleep=time.sleep):
    """Caller provides credentials/transports after review. Default target is local only."""
    with locked(path) as state:
        slot, wear = edition_at(clock())
        job = state.read(slot, 'job')
        if not job:
            data = snapshot(source, clock, sleep)
            window(clock, slot, data['package'])
            job = dict(data=data, slot=slot, wear=wear,
                       revision=digest(encode([data['package'], data['main'], data['guide']])),
                       mode='shadow' if target is None else 'publish')
            state.save(slot, 'job', job)
        require(job['mode'] == ('shadow' if target is None else 'publish'), 'cannot promote test state')
        require(job['slot'] == slot and job['wear'] == wear, 'edition checkpoint mismatch')
        data = job['data']
        pkg = data['package']
        require(job['revision'] == digest(encode([pkg, data['main'], data['guide']])),
                'checkpoint integrity mismatch')
        staged = state.read(slot, 'candidate')
        if staged is None:
            window(clock,slot,pkg)
            done = generate(state, job, writers, clock, sleep)
            file = assemble(data, done, slot, clock())
            issues = review(data, file, wear, final=True)
            require(not issues, 'final editorial review failed: ' + str(issues)[:400])
            window(clock, slot, pkg)
            state.save(slot, 'candidate', file)
        else:
            file = staged
            require(file['edition'] == slot.split('/')[1] and
                    stamp(file['generated_at']).astimezone(PACIFIC).date().isoformat() == slot[:10],
                    'wrong edition in checkpoint')
            require(not review(data, file, wear, final=True), 'candidate failed repeat review')
        body = encode(file) + b'\n'
        report = dict(slot=slot, count=len(file['outlooks']), unavailable=pkg['unavailable'],
                      sha256=digest(body), forecast=data['source'], guide=data['main'],
                      generated_at=file['generated_at'], attire=wear,
                      monthly_micro_usd=state.usage(slot[:7]))
        if target is None:
            return dict(report, status='shadow', published=False)
        from delivery import deliver
        return deliver(state, job, body, report, source, target, clock, sleep, window)


def poll(path, slot, source, public_bytes, *, attempts=7, sleep=time.sleep):
    """Read-only delivery check. No writer, target, publish window or new edition."""
    from delivery import verify_delivery
    require(1 <= attempts <= 7, 'invalid poll count')
    for i in range(attempts):
        # Release the single-host lock before waiting for the next feed build.
        with locked(path) as state:
            report = state.read(slot, 'report')
            require(report and report.get('git_verified'), 'no verified commit to poll')
            doc = state.read(slot, 'candidate')
            require(digest(encode(doc) + b'\n') == report['sha256'], 'candidate changed')
            try:
                result = verify_delivery(report, doc, source, public_bytes)
            except (OSError, ValueError, KeyError, Blocked) as exc:
                result = dict(report, status='awaiting delivery', reason=str(exc)[:240])
            else:
                result.pop('reason', None)
            state.save(slot, 'report', result)
        if result['status'] == 'feed verified' or i == attempts - 1:
            return result
        sleep(300)
