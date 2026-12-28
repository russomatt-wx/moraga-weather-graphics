"""Offline tests only. No network or credentials. Run from this directory."""
import copy
import json
import sys
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path

from delivery import Github, verify_delivery, FILE, BRANCH
from publisher import poll, run, review, assemble, checked_entries
from snapshot import ROOT, encode, snapshot, stamp, edition_at, fresh, digest, retry
from state import Blocked, locked, MONTH, SLOT, amount
from writer import Writer, Temporary, parse, ask

AT = stamp('2026-12-28T01:50:00Z')
SLOT_ID = '2026-12-27/evening'
WEAR = '2026-12-28'


def fixture(folder):
    """Build 58 synthetic locations around one storm case. No operational output."""
    sample=json.loads(Path(__file__).with_name('fixture.json').read_text())
    when=sample['built_at']
    keys=[row['key'] for row in json.loads((ROOT/'locations.json').read_bytes())['locations']]
    require_count = 58
    if len(keys) != require_count:
        raise ValueError('review test coverage for changed roster')
    parts=[]
    (folder/'regions').mkdir()
    for offset in range(0,len(keys),7):
        keys7=keys[offset:offset+7]
        group='offline-'+str(offset)
        part=dict(file='regions/'+group+'.json',locations=keys7)
        parts.append(part)
        rows={k:dict(sample,name=k,place=k,group=group) for k in keys7}
        (folder/part['file']).write_bytes(encode(dict(schema_version=1,generated_at=when,
                                                     group=group,locations=rows)))
    (folder/'index.json').write_bytes(encode(dict(schema_version=1,generated_at=when,
        unavailable={},location_keys=keys,location_count=len(keys),parts=parts)))
    regional=dict(nws_discussions={sample['nws_office']:dict(key_messages='Rain and strong winds',
        update='',short_term='A cold front brings rain and wind.',long_term='More rain this week.')})
    (folder/'regional.json').write_bytes(encode(dict(schema_version=1,generated_at=when,regional=regional)))
    (folder/'outlook-check.json').write_bytes(encode(dict(checked_at=when,notes={})))


class Source:
    def __init__(self, root):
        self.root, self.calls = root, []

    def head(self, name):
        return 'a'*40 if name == 'main' else 'b'*40

    def get(self, sha, path):
        self.calls.append((sha, path))
        return ((ROOT if sha == 'a'*40 else self.root)/path).read_bytes()


class Sink:
    def __init__(self):
        self.parent = 'f'*40
        self.content = encode(dict(generated_at='2026-12-27T16:10:00Z', edition='morning',
                                   forecast_package_generated_at='2026-12-27T15:15:00Z'))
        self.writes = 0
        self.timeout = False

    def current(self):
        return self.parent, digest(self.content), self.content

    def replace(self, body, sha, slot):
        assert sha == digest(self.content)
        self.writes += 1
        self.parent, self.content = 'c'*40, body
        if self.timeout:
            raise TimeoutError()
        return self.parent

    def inspect(self, sha, base, body):
        assert (sha, base, body) == ('c'*40, 'f'*40, self.content)
        return 'https://example.invalid/commit/' + sha

    def raw(self):
        return self.content


def draft(key, loc, date):
    # Artificial transport fixture. Deliberately repetitive in structure.
    alerts = ', '.join(a['event'] for a in loc['alerts'])
    body = f"""At {loc['place']}, the main concern for {key} is the developing Pacific storm. {key} has these active alerts today including {alerts}. A front brings the first rain Monday as moisture moving inland rises over hills and condenses over the area near {key}.

Tuesday may be a difficult day for outdoor plans around {key} as a stronger system gathers more moisture. Wind on exposed stretches near {key} may be a concern through Wednesday as heavier rain begins to soak the ground and the front slows.

By Thursday around {key} the front could be moving away as colder air overhead encourages more showers. New Year's Day could still have rain near {key} before winds ease later in the week. The weekend could give people in {key} more time outside as the breeze fades."""
    return dict(headline=f'Pacific storms may bring a windy week to {key}', full_narrative=body,
                attire=dict(for_date=date, headline=f'Keep a hood handy in {key}',
                narrative=f'For {key} choose a hooded rain jacket over a warm sweater and waterproof boots for the steady rain. Let a snug hood handle the gusts around {key}.',
                layers=dict(icon='rain-jacket', text='Hooded rain jacket'),
                footwear=dict(icon='waterproof', text='Waterproof shoes'),
                umbrella=dict(use='too-windy', text='Use your hood')))


class Tests(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.path = Path(t.name)
        with locked(self.path, initialize=True):
            pass

    def test_budget_survives_interruption(self):
        with locked(self.path) as db:
            token = db.reserve(SLOT_ID, 'sample', SLOT, AT)
            with self.assertRaises(BlockingIOError):
                with locked(self.path):
                    pass
        with locked(self.path) as db:
            self.assertEqual(db.usage('2026-12'), SLOT)
            with self.assertRaises(Blocked):
                db.reserve(SLOT_ID, 'sample', 1, AT)
            db.settle(token, 14, 20, 24)
            self.assertEqual(db.usage('2026-12'), 14)
            self.assertEqual(db.usage('2027-01'), 0)
            with self.assertRaises(Blocked):
                db.settle(token, 0, 0, 0)

    def test_month_and_cross_month(self):
        with locked(self.path) as db:
            for n in range(62):
                db.reserve(f'2026-12-{1+n//2:02}/'+('evening' if n%2 else 'morning'), 'mock', SLOT, AT)
            self.assertEqual(db.usage('2026-12'), 62*SLOT)
            with self.assertRaisesRegex(Blocked,'monthly'):
                db.reserve('2026-12-01/manual','mock',MONTH-62*SLOT+1,AT)
            self.assertEqual(db.usage('2027-01'), 62*SLOT)
            self.assertEqual(amount(1, 1), 1)

    def test_free_only_fallback(self):
        calls = []
        def send(*args):
            calls.append(1)
            return '{}', 30, 20
        paid = Writer('fake', send, 10, 50)
        with locked(self.path) as db:
            with self.assertRaisesRegex(Blocked,'disabled'):
                paid.generate(db,SLOT_ID,b'{}',1,lambda: AT)
            self.assertFalse(calls)
            free = Writer('fixture',send,verified_free=True)
            paid = Writer('sim',send,10,50,approved=True)
            paid.generate(db,SLOT_ID,b'{}',1,lambda:AT)
            self.assertEqual(db.usage('2026-12'),13)
            db.reserve(SLOT_ID,'sim',SLOT-13,AT)
            self.assertEqual(ask([paid,free],db,SLOT_ID,b'{}',1,lambda:AT), '{}')
            self.assertEqual(len(calls),2)
            with self.assertRaises(Blocked):
                ask([free,paid],db,SLOT_ID,b'{}',1,lambda:AT)

    def test_provider_shapes(self):
        from adapters import responses, free_gemini
        def openai(path, payload, ticket):
            self.assertEqual(payload['max_output_tokens'], 640)
            self.assertFalse(payload['store'])
            return 200, dict(status='completed', usage=dict(input_tokens=19,output_tokens=9,total_tokens=28),
                output=[{'type':'reasoning'},dict(type='message',role='assistant',
                        content=[dict(type='output_text',text='{}')])])
        self.assertEqual(responses(openai)('fake',b'{}',640,'i'), ('{}',19,9))
        def gemini(path, payload, ticket):
            self.assertEqual(payload['generationConfig']['maxOutputTokens'],640)
            return 200, dict(usageMetadata=dict(promptTokenCount=20,totalTokenCount=28),
                            candidates=[dict(finishReason='STOP',content=dict(parts=[dict(text='{}')]))])
        self.assertEqual(free_gemini(gemini)('gemini-test',b'{}',640,'i'),('{}',20,8))
        with self.assertRaises(Temporary):
            responses(lambda *a:(429,{}))('fake',b'{}',640,'i')

    def test_unknown_usage(self):
        with locked(self.path) as db:
            m = Writer('fake',lambda *a: ('{}',1,641),10,50,approved=True)
            with self.assertRaises(Blocked):
                m.generate(db,SLOT_ID,b'{}',1,lambda:AT)
            self.assertGreater(db.usage('2026-12'), 0)
            for _ in range(3):
                db.reserve(SLOT_ID, 'mock', 0, AT, ['Moraga'])
            with self.assertRaisesRegex(Blocked, 'attempt'):
                db.reserve(SLOT_ID, 'mock', 0, AT, ['Moraga'])

    def test_pacific(self):
        for offset in ('-07:00','-08:00'):
            date = '2026-07-30' if offset=='-07:00' else '2026-12-31'
            for hour, name in [('05:30','morning'), ('16:45','evening')]:
                dt = datetime.fromisoformat(date+'T'+hour+offset)
                self.assertEqual(edition_at(dt), (date+'/'+name,str(dt.date()+timedelta(days=int(name=='evening')))))
        self.assertEqual(edition_at(stamp('2026-03-08T12:30:00Z'))[0], '2026-03-08/morning')
        self.assertEqual(edition_at(stamp('2026-11-01T13:30:00Z'))[0], '2026-11-01/morning')

    def test_invalid_inputs(self):
        for hours in (-1,4.01):
            with self.assertRaises(Blocked):
                fresh({'generated_at': (AT-timedelta(hours=hours)).isoformat()},AT)
        fresh({'generated_at': (AT-timedelta(hours=4)).isoformat()},AT)
        with self.assertRaises(ValueError):
            parse('{"A":0,"A":1}')
        with self.assertRaises(Blocked):
            with locked(self.path/'absent'):
                pass

    def test_readback(self):
        import base64
        def api(method, path, payload):
            self.assertEqual(method,'GET')
            if '/contents/' in path:
                return dict(type='file',encoding='base64',sha='e'*40,
                            content=base64.b64encode(b'candidate').decode())
            return dict(sha='b'*40,parents=[dict(sha='a'*40)],
                        files=[dict(filename=FILE,status='modified')])
        repo = Github(api,lambda:b'')
        self.assertTrue(repo.inspect('b'*40,'a'*40,b'candidate').endswith('b'*40))
        with self.assertRaisesRegex(Blocked,'content mismatch'):
            repo.inspect('b'*40,'a'*40,b'different')

    def test_github_contract(self):
        sent = []
        def api(method, path, payload):
            sent.append((method,path,payload))
            if method == 'PUT':
                return {'commit':{'sha':'b'*40}}
            return {'sha':'b'*40,'parents':[{'sha':'a'*40}], 'files':[
                {'filename':FILE,'status':'modified'}, {'filename':'main','status':'added'}]}
        with self.assertRaisesRegex(Blocked, 'publication disabled'):
            Github(api,lambda: b'').replace(b'{}','old',SLOT_ID)
        self.assertFalse(sent)
        target = Github(api, lambda: b'', allow_write=True)
        self.assertEqual(target.replace(b'{}','old',SLOT_ID),'b'*40)
        self.assertEqual(sent[0][2]['branch'],BRANCH)
        self.assertEqual(sent[0][2]['sha'],'old')
        self.assertTrue(sent[0][1].endswith('/contents/'+FILE))
        with self.assertRaises(Blocked):
            target.inspect('b'*40,'a'*40,b'{}')


class Replay(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if len(sys.argv) > 1:
            cls.source = Source(Path(sys.argv[1]))
        else:
            sandbox = tempfile.TemporaryDirectory()
            cls.addClassCleanup(sandbox.cleanup)
            fixture(Path(sandbox.name))
            cls.source = Source(Path(sandbox.name))
        cls.time = stamp(json.loads(cls.source.get('b'*40,'index.json'))['generated_at']) + timedelta(seconds=15)
        cls.data = snapshot(cls.source,lambda:cls.time)
        cls.slot, cls.wear = edition_at(cls.time)
        cls.rows = {k:draft(k,v,cls.wear) for k,v in cls.data['package']['locations'].items()}

    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.path = Path(t.name)
        self.calls = []
        self.now = self.time
        self.clock = lambda:self.now
        with locked(self.path, initialize=True):
            pass

    def publish(self, send, target=None):
        return run(self.path,self.source,[Writer('fixture',send,verified_free=True)],self.clock,
                   target=target,sleep=lambda n:None)

    def mock(self,model,prompt,limit,ticket):
        keys = list(json.loads(prompt)['locations'])
        self.calls.append(keys)
        return encode({k:self.rows[k] for k in keys}),100,50

    def test_reject_bad_output(self):
        k,l = list(self.rows)[:2]
        changed = copy.deepcopy(self.rows)
        changed[k]['full_narrative'] = changed[k]['full_narrative'].replace('Flood Watch','Rain')
        changed[k]['attire']['for_date'] = '2001-01-01'
        changed[l]['headline'] = changed[k]['headline']
        changed[l]['full_narrative'] += ' Extra detail.' * 11
        errors = review(self.data,assemble(self.data,changed,self.slot,self.time),self.wear)
        self.assertIn('Flood Watch',str(errors[k]))
        self.assertIn('clothing date',str(errors[k]))
        self.assertIn('130',str(errors[l]))
        self.assertIn('repeated',str(errors[l]))
        del changed[l]
        with self.assertRaisesRegex(Blocked,'partial'):
            review(self.data,assemble(self.data,changed,self.slot,self.time),self.wear,True)

    def test_unavailable(self):
        origin=self.source.get
        key=self.data['parts'][0][0]
        def omit(sha,path):
            body=origin(sha,path)
            if path=='index.json':
                x=json.loads(body)
                x['unavailable'][key]='missing card'
                x['location_count']-=1
                x['parts'][0]['locations'].remove(key)
                return encode(x)
            if path.startswith('regions/'):
                x=json.loads(body)
                x['locations'].pop(key,None)
                return encode(x)
            return body
        local=Source(self.source.root)
        local.get=omit
        p=snapshot(local,self.clock,lambda _:None)
        self.assertEqual(len(p['package']['locations']),57)
        self.assertEqual(p['package']['unavailable'],{key:'missing card'})

    def test_whole_edition_budget(self):
        writers = [Writer('expensive-fixture',self.mock,50,100,approved=True)]
        with self.assertRaisesRegex(Blocked, 'entire edition'):
            run(self.path,self.source,writers,self.clock)
        self.assertFalse(self.calls)
        with locked(self.path) as db:
            self.assertEqual(db.usage(self.slot[:7]),0)
        writers.append(Writer('free-fixture',self.mock,verified_free=True))
        self.assertFalse(run(self.path,self.source,writers,self.clock)['published'])
        with locked(self.path) as db:
            self.assertEqual(db.usage(self.slot[:7]),0)

    def test_nonpublication(self):
        t=Sink()
        def invalid(*args):
            self.calls.append(1)
            return '???', 0, 0
        with self.assertRaisesRegex(Blocked,'0/58'):
            self.publish(invalid,t)
        self.assertEqual(len(self.calls), 3*len(self.data['parts']))
        with self.assertRaisesRegex(Blocked,'0/58'):
            self.publish(invalid,t)
        self.assertEqual(len(self.calls),3*len(self.data['parts']))
        self.assertEqual(t.writes,0)

    def test_delivery_pending(self):
        t=Sink()
        result=self.publish(self.mock,t)
        self.assertTrue(result['git_verified'])
        self.assertEqual(result['status'],'awaiting delivery')
        self.assertEqual(t.writes,1)
        with self.assertRaisesRegex(Blocked,'public feed'):
            verify_delivery(result,json.loads(t.raw()),self.source,lambda:b'{}')

    def test_entries(self):
        issues = review(self.data,assemble(self.data,self.rows,self.slot,self.time),self.wear,True)
        self.assertFalse(issues,str(issues)[:640])

    def test_snapshot_faults(self):
        local = Source(self.source.root)
        get = local.get
        def broken(sha,path):
            b=get(sha,path)
            if path==self.data['package']['locations']['Moraga']['group'].join(['regions/','.json']):
                raise TimeoutError('mock read')
            return b
        local.get=broken
        with self.assertRaisesRegex(Blocked,'3 attempts'):
            snapshot(local,self.clock,lambda n:None)
        self.assertEqual(sum(p.startswith('regions/') for _,p in local.calls),len(self.data['parts'])+2)
        def changed(sha,path):
            b=get(sha,path)
            if path.startswith('regions/'):
                return encode(dict(json.loads(b),generated_at='2020-01-01T00:00:00Z'))
            return b
        local.get=changed
        with self.assertRaisesRegex(Blocked,'mixed'):
            snapshot(local,self.clock,lambda n:None)

    def test_recovery(self):
        def kill(*args):
            if len(self.calls)==2:
                raise KeyboardInterrupt()
            return self.mock(*args)
        with self.assertRaises(KeyboardInterrupt):
            self.publish(kill)
        result=self.publish(self.mock)
        self.assertEqual(result['count'],len(self.rows))
        self.assertFalse(result['published'])
        self.assertEqual(len(self.calls),len(self.data['parts']))
        self.assertEqual(self.publish(self.mock), result)
        self.assertEqual(len(self.calls),len(self.data['parts']))

    def test_selective_repair(self):
        bad=self.data['parts'][0][0]
        def corrupt(*args):
            body,a,b=self.mock(*args)
            answer=json.loads(body)
            if len(self.calls)==1:
                answer[bad]['attire']['for_date']='2001-01-01'
            return encode(answer),a,b
        self.publish(corrupt)
        self.assertEqual(self.calls[1],[bad])

    def test_no_stale_or_partial(self):
        target=Sink()
        def late(*args):
            self.now += timedelta(hours=5)
            return self.mock(*args)
        with self.assertRaisesRegex(Blocked,'stale'):
            self.publish(late,target)
        self.assertEqual(target.writes,0)

    def test_changed_inputs(self):
        # A content-only change on main should not suppress the edition.
        sink = Sink()
        original = self.source.get
        get_head = self.source.head
        def head(branch):
            if branch == 'main' and self.calls:
                return 'd'*40
            return get_head(branch)
        def get(rev, path):
            if rev == 'd'*40:
                if path == 'docs/CHATGPT.md' and not allow:
                    return b'new editorial rules'
                rev = 'a'*40
            return original(rev, path)
        self.source.head = head
        self.source.get = get
        self.addCleanup(delattr,self.source,'head')
        self.addCleanup(delattr,self.source,'get')
        allow = False
        with self.assertRaisesRegex(Blocked,'editorial input changed'):
            self.publish(self.mock,sink)
        self.assertEqual(sink.writes,0)
        allow = True
        self.assertTrue(self.publish(self.mock,sink)['git_verified'])
        self.assertEqual(sink.writes,1)
        self.assertEqual(len(self.calls),len(self.data['parts']))

    def test_delayed_check(self):
        sink = Sink()
        self.publish(self.mock,sink)
        sleeps = []
        pending = poll(self.path,self.slot,self.source,lambda:b'cached',attempts=2,sleep=sleeps.append)
        self.assertEqual(sleeps,[300])
        self.assertEqual(pending['status'],'awaiting delivery')
        file = json.loads(sink.raw())
        n = len(self.rows)
        check = dict(file_read=True,file_generated_at=file['generated_at'],
            forecast_package_used=file['forecast_package_generated_at'],accepted=n,
            rejected={},missing=[],unknown_keys=[],notes={},attire=dict(accepted=n,rejected={}),
            repeated_text=[],checked_at=file['generated_at'])
        local = Source(self.source.root)
        local.get = lambda sha,path:encode(check)
        self.assertEqual(poll(self.path,self.slot,local,sink.raw,attempts=1)['status'],'feed verified')
        check['attire']['accepted']-=1
        self.assertEqual(poll(self.path,self.slot,local,sink.raw,attempts=1)['status'],'awaiting delivery')
        self.assertEqual(sink.writes,1)
        self.assertEqual(len(self.calls),len(self.data['parts']))

    def test_new_forecast(self):
        sink = Sink()
        original = self.source.get
        def get(rev,path):
            if self.calls and path == 'index.json':
                return encode(dict(generated_at='2026-12-28T02:00:00Z'))
            return original(rev,path)
        self.source.get = get
        self.addCleanup(delattr,self.source,'get')
        with self.assertRaisesRegex(Blocked,'new forecast'):
            self.publish(self.mock,sink)
        self.assertEqual(sink.writes,0)

    def test_publication(self):
        t=Sink()
        t.timeout=True
        def check():
            f=json.loads(t.raw())
            n=len(self.rows)
            return encode(dict(file_read=True,file_generated_at=f['generated_at'],
                forecast_package_used=f['forecast_package_generated_at'],accepted=n,
                rejected={},missing=[],unknown_keys=[],notes={},attire=dict(accepted=n,rejected={}),
                repeated_text=[],checked_at=f['generated_at']))
        original=self.source.get
        def get(sha,key):
            if key=='outlook-check.json' and t.writes:
                return check()
            return original(sha,key)
        self.source.get=get
        self.addCleanup(delattr,self.source,'get')
        self.assertEqual(self.publish(self.mock,t)['status'],'feed verified')
        self.assertEqual(self.publish(self.mock,t)['status'],'feed verified')
        self.assertEqual(t.writes,1)
        t.content=b'{}'
        with self.assertRaisesRegex(Blocked,'unconfirmed'):
            self.publish(self.mock,t)
        self.assertEqual(t.writes,1)


if __name__ == '__main__':
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(Tests)
    suite.addTests(unittest.defaultTestLoader.loadTestsFromTestCase(Replay))
    raise SystemExit(not unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful())
