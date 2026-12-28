"""Read one immutable forecast generation using an injected GitHub reader."""
import hashlib
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path

from jsonschema import Draft202012Validator, FormatChecker
from state import PACIFIC, Blocked, require

ROOT = Path(__file__).resolve().parents[3]
GUIDE = 'docs/CHATGPT.md'
RESULT = 'chatgpt/weather-outlooks.schema.json'
INPUT = 'chatgpt/forecast-package.schema.json'
CODE = ('scripts/editorial/feed.js', 'scripts/editorial/package.js',
        'scripts/editorial/checks.js', 'locations.json')


def encode(data):
    return json.dumps(data, ensure_ascii=False, allow_nan=False, sort_keys=True,
                      separators=(',', ':')).encode()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def validator(schema):
    Draft202012Validator.check_schema(schema)
    # A new remote schema must never cause arbitrary external reference fetches.
    def inspect(obj):
        if isinstance(obj, dict):
            for key, val in obj.items():
                if key in ('$ref', '$dynamicRef'):
                    require(val.startswith('#/'), 'external schema reference')
                inspect(val)
        if isinstance(obj, list):
            for item in obj:
                inspect(item)
    inspect(schema)
    return Draft202012Validator(schema, format_checker=FormatChecker())


def stamp(t):
    dt = datetime.fromisoformat(t)
    require(dt.utcoffset() == timedelta(0), 'timestamp must be UTC')
    return dt


def edition_at(now):
    now = now.astimezone(PACIFIC)
    minute = now.hour * 60 + now.minute
    require(minute >= 330, 'before morning slot')
    kind = 'evening' if minute >= 1005 else 'morning'
    day = now.date()
    return f'{day}/{kind}', str(day + timedelta(days=int(kind == 'evening')))


def fresh(package, now):
    age = now - stamp(package['generated_at'])
    require(timedelta(0) <= age <= timedelta(hours=4),
            f"invalid or stale package {package['generated_at']}, age {age}")


def retry(fn, label, sleep=time.sleep):
    for attempt in range(3):
        try:
            return fn()
        except (OSError, ValueError, TimeoutError) as exc:
            if attempt == 2:
                raise Blocked(f'{label} failed after 3 attempts: {exc}') from exc
            sleep((2, 8)[attempt])


def snapshot(source, clock, sleep=time.sleep):
    head = lambda branch: retry(lambda: source.head(branch), branch, sleep)
    main, ref = head('main'), head('forecast-package')
    require(all(re.fullmatch('[0-9a-f]{40}', s) for s in (main, ref)), 'unpinned source')

    def read(path, rev=ref, raw=False):
        def fetch():
            data = source.get(rev, path)
            return data if raw else json.loads(data)
        return retry(fetch, path, sleep)

    guide = read(GUIDE, main, True)
    check = read('outlook-check.json')
    index = read('index.json')
    regional = read('regional.json')
    fresh(index, clock())
    require(index['schema_version'] == regional['schema_version'] == 1, 'input format')
    require(check.get('checked_at') and isinstance(check.get('notes'),dict), 'previous check missing')
    require(regional['generated_at'] == index['generated_at'], 'regional snapshot mismatch')
    paths = [p['file'] for p in index['parts']]
    require(paths and len(set(paths)) == len(paths) and
            all(re.fullmatch(r'regions/[a-z0-9-]+\.json', f) for f in paths), 'invalid paths')
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = [pool.submit(read, f) for f in paths]
    errors = [str(f.exception()) for f in futures if f.exception()]
    require(not errors, f'{len(paths)-len(errors)}/{len(paths)} parts, {errors}')
    locations, batches = {}, []
    for part, future in zip(index['parts'], futures):
        data = future.result()
        keys = part['locations']
        require(data['generated_at'] == index['generated_at'] and data['schema_version'] == 1
                and data['group'] == Path(part['file']).stem and 1 <= len(keys) <= 7
                and set(keys) == set(data['locations']) and len(set(keys)) == len(keys)
                and not locations.keys() & set(keys), f"mixed or duplicate part {part['file']}")
        batches.append(keys)
        locations.update(data['locations'])

    for filename in (*CODE, GUIDE, INPUT, RESULT):
        remote = guide if filename == GUIDE else read(filename, main, True)
        require((ROOT / filename).read_bytes() == remote, f'update audited checkout: {filename}')
    expected = [l['key'] for l in json.loads((ROOT / 'locations.json').read_text())['locations']]
    missing = index['unavailable']
    require(index['location_keys'] == expected and set(locations).isdisjoint(missing)
            and set(locations).union(missing) == set(expected)
            and len(locations) == index['location_count'] > 0, 'incomplete coverage')
    package = {k: index[k] for k in ('schema_version','generated_at','location_count','unavailable')}
    package.update(timezone=PACIFIC.key, regional=regional['regional'], locations=locations)
    validator(json.loads((ROOT / INPUT).read_text())).validate(package)
    local = clock().astimezone(PACIFIC).date()
    for key, loc in locations.items():
        require(not loc.get('kept_from_previous_package') and
                stamp(loc['built_at']) == stamp(package['generated_at']), f'{key}: carried over')
        require(len(loc['days']) >= 7 and all(d['date'] == str(local + timedelta(days=n))
                for n,d in enumerate(loc['days'][:7])), f'{key}: dates')
        require(loc['nws_office'] in package['regional']['nws_discussions']
                and len(loc['comfort']) >= 2, f'{key}: incomplete evidence')
        require(all(d['date'] == str(local + timedelta(days=n))
                    for n,d in enumerate(loc['comfort'][:2])), f'{key}: clothing dates')
    return dict(package=package, parts=batches, check=check, source=ref, main=main,
                guide=guide.decode(), schema=json.loads((ROOT / RESULT).read_text()))
