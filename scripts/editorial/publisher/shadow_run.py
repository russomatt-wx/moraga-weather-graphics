"""Standalone trial with a read-only source and no publishing target."""
import argparse
import http.client
import json
import re
import sys
import sqlite3
from datetime import datetime, timezone, timedelta
from pathlib import Path
from urllib.parse import quote

from delivery import REPO
from local_writer import AwaitingDraft, Inbox, local_writer
from publisher import run, window
from snapshot import ROOT, CODE, GUIDE, INPUT, RESULT, digest, encode, edition_at, stamp
from state import Blocked, locked, require


class Public:
    """No token, redirects, configured proxy, state updates or writes to GitHub."""
    @staticmethod
    def read(host, path):
        client = http.client.HTTPSConnection(host, timeout=25)
        try:
            client.request('GET', path, headers={'User-Agent':'DiabloEditorialShadow/1',
                                                'Cache-Control':'no-cache'})
            response = client.getresponse()
            if response.status in (408,429,500,502,503,504):
                raise OSError('read unavailable: '+str(response.status))
            require(response.status == 200, 'read refused: '+path+' HTTP '+str(response.status))
            data = response.read(2_000_001)
            require(len(data) <= 2_000_000,'oversize source file')
            return data
        except http.client.HTTPException as exc:
            raise OSError('reader interrupted') from exc
        finally:
            client.close()

    def head(self, branch):
        require(branch in ('main','forecast-package'), 'unsupported source branch')
        path = '/repos/'+REPO+'/git/ref/heads/'+branch
        return json.loads(self.read('api.github.com',path))['object']['sha']

    def get(self, sha, path):
        require(re.fullmatch('[a-f0-9]{40}',sha), 'bad SHA')
        return self.read('raw.githubusercontent.com','/'+REPO+'/'+sha+'/'+quote(path))


class Replay:
    """Offline content IDs are not Git commits. Stage all files before the run."""
    @staticmethod
    def read(root, name):
        path = (root / name).resolve()
        require(path.is_relative_to(root), 'file outside snapshot')
        return path.read_bytes()

    def __init__(self, folder):
        root = Path(folder).resolve(strict=True)
        self.files = {}
        def pin(files):
            rev = digest(encode({name:digest(raw) for name,raw in files.items()}))[:40]
            self.files[rev] = files
            return rev
        self.main = pin({k:self.read(ROOT,k) for k in (*CODE,GUIDE,INPUT,RESULT)})
        data = {k:self.read(root,k) for k in ['outlook-check.json','index.json','regional.json']}
        for group in json.loads(data['index.json'])['parts']:
            path = group['file']
            require(re.fullmatch(r'regions/[a-z0-9-]+\.json',path), 'invalid region path')
            data[path] = self.read(root,path)
        self.ref = pin(data)
        self.when = stamp(json.loads(data['index.json'])['generated_at']) + timedelta(seconds=15)

    def head(self, branch):
        return {'main':self.main, 'forecast-package':self.ref}[branch]

    def get(self, sha, path):
        return self.files[sha][path]


def execute(path, source, writer, clock, *, sleep=None):
    """CLI entry point: no paid writers and no target parameter."""
    slot, _ = edition_at(clock())
    require(writer.verified_free, 'shadow runner only supports local or handoff writers')
    with locked(path) as db:
        realm = 'replay' if isinstance(source,Replay) else 'github'
        require(db.read('shadow','realm',realm)==realm,'use a separate state for a different source')
        db.save('shadow','realm',realm)
        job = db.read(slot,'job')
        if job:
            require(job['mode']=='shadow','live state not allowed')
            require(not isinstance(source,Replay) or
                    source.head('forecast-package') == job['data']['source'],'different replay; use a separate ledger')
            window(clock,slot,job['data']['package'])
    try:
        result = run(path, source, [writer], clock, **({} if sleep is None else dict(sleep=sleep)))
    except AwaitingDraft as err:
        with locked(path) as db:
            return dict(status='waiting',request=str(err.args[0]),slot=slot,published=False,
                        validated=len(db.read(slot,'done',{})))
    with locked(path) as db:
        job, doc = db.read(slot,'job'), db.read(slot,'candidate')
        window(clock,slot,job['data']['package'])
        body = encode(doc)+b'\n'
        require(result['status']=='shadow' and not result['published']
                and result['sha256']==digest(body),'unexpected candidate')
        dest = Path(path)/(slot.replace('/','-')+'.shadow.json')
        temp = dest.with_suffix('.part')
        temp.write_bytes(body)
        temp.replace(dest)
        batch_count = len(job['data']['parts'])
        count, inp, out = db.db.execute(
            'SELECT count(*),sum(input),sum(output) FROM calls WHERE slot=?',(slot,)).fetchone()
        return dict(result, candidate=str(dest), batches=batch_count,
                    requests=count, input_tokens=inp, output_tokens=out,
                    replay=isinstance(source,Replay))


def cli():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--state',type=Path,required=True)
    p.add_argument('--init',action='store_true',help='create a new private shadow ledger and exit')
    src=p.add_mutually_exclusive_group()
    src.add_argument('--snapshot',type=Path,help='offline storm archive; simulated historical clock')
    src.add_argument('--github',action='store_true',help='public unauthenticated GET only')
    mode=p.add_mutually_exclusive_group()
    mode.add_argument('--offline-local',action='store_true',help='dedicated offline model at 127.0.0.1:8080')
    mode.add_argument('--inbox',action='store_true',help='filesystem exchange, no model calls')
    a=p.parse_args()
    if a.init:
        require(not (a.snapshot or a.github or a.inbox or a.offline_local),'initialize separately')
        with locked(a.state,initialize=True) as db:
            db.save('shadow','runner',1)
        return dict(status='initialized',published=False)
    require((a.snapshot or a.github) and (a.inbox or a.offline_local),'select a source and a writer')
    with locked(a.state) as db:
        require(db.read('shadow','runner')==1,'not a trial ledger')
    if a.snapshot:
        require(not a.state.resolve().is_relative_to(a.snapshot.resolve()), 'keep the ledger outside the export')
        reader=Replay(a.snapshot)
        clock=lambda:reader.when
    else:
        reader=Public()
        clock=lambda:datetime.now(timezone.utc)
    return execute(a.state,reader,Inbox(a.state) if a.inbox else local_writer(),clock)


if __name__=='__main__':
    try:
        print(json.dumps(cli(),sort_keys=True))
    except (Blocked, OSError, ValueError, KeyError, sqlite3.Error) as err:
        print(json.dumps(dict(status='blocked',published=False,reason=str(err)[:480])),file=sys.stderr)
        sys.exit(1)
