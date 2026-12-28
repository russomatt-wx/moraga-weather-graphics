"""Exercise the real shadow runner, including both zero-charge integrations."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from local_writer import Inbox, local_writer, loopback
from shadow_run import Replay, Public, execute
from snapshot import edition_at, encode, digest, snapshot
from state import locked, Blocked
from test_publisher import fixture, draft
from writer import Temporary


class Shadow(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        fixture(Path(temp.name))
        cls.reader = Replay(Path(temp.name))
        cls.slot, cls.wear = edition_at(cls.reader.when)
        cls.data = snapshot(cls.reader, lambda:cls.reader.when)

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        with locked(self.dir,initialize=True):
            pass
        self.calls = []
        self.now = lambda:self.reader.when

    def draft(self, keys):
        return {k:draft(k,self.data['package']['locations'][k],self.wear) for k in keys}

    def fake(self, raw, ticket):
        msg = json.loads(raw)
        self.assertEqual(msg['model'],'diablo-local')
        self.assertEqual(msg['stream'],False)
        req = json.loads(msg['messages'][1]['content'])
        keys = list(req['locations'])
        self.calls.append(keys)
        obj = self.draft(keys)
        if len(self.calls)==1:
            obj[keys[0]]['attire']['for_date']='2000-01-01'
        return 200, encode(dict(model=msg['model'], choices=[dict(finish_reason='stop',
            message=dict(role='assistant',content=encode(obj).decode()))],
            usage=dict(prompt_tokens=500,completion_tokens=300)))

    def test_shadow_inference(self):
        def offline():
            return execute(self.dir,self.reader,local_writer(self.fake),self.now,sleep=lambda _:None)
        result=offline()
        self.assertFalse(result['published'])
        self.assertEqual(result['count'],58)
        self.assertEqual(result['batches'],9)
        self.assertEqual(result['requests'],10)
        self.assertEqual(self.calls[1],[self.calls[0][0]])
        self.assertEqual(result['monthly_micro_usd'],0)
        self.assertEqual(result['sha256'],digest(Path(result['candidate']).read_bytes()))
        self.assertEqual(result,offline())
        self.assertEqual(len(self.calls),10)

    def test_disk_exchange(self):
        pause=lambda:execute(self.dir,self.reader,Inbox(self.dir),self.now,sleep=lambda _:None)
        r=pause()
        self.assertEqual(r,pause())
        with locked(self.dir) as db:
            self.assertEqual(db.db.execute('select count(*) from calls').fetchone()[0],0)
        rounds=0
        while r.get('status')=='waiting':
            ask=Path(r['request'])
            keys=list(json.loads(ask.read_bytes())['locations'])
            ask.with_name(ask.name.replace('.request.', '.reply.')).write_bytes(encode(self.draft(keys)))
            rounds+=1
            self.assertLessEqual(rounds,9)
            r=pause()
        self.assertEqual(rounds,9)
        self.assertFalse(r['published'])
        self.assertEqual(r['count'],58)
        self.assertEqual(r['requests'],rounds)

    def test_existing_copy_wins_even_if_later_alphabetically(self):
        from publisher import checked_entries
        import copy
        new, old = sorted(self.data['package']['locations'])[0::57]
        drafts = self.draft([new,old])
        drafts[new]['headline'] = drafts[old]['headline']
        saved = {old:copy.deepcopy(drafts[old])}
        errors = checked_entries(self.data,[new],{new:drafts[new]},saved,
                                 self.slot,self.wear,self.reader.when)
        self.assertEqual(list(errors),[new])
        self.assertIn('repeated',str(errors[new]))
        self.assertEqual(saved,{old:drafts[old]})

    def test_private_state(self):
        import os
        self.dir.chmod(0o755)
        with self.assertRaises(Blocked):
            execute(self.dir,self.reader,local_writer(self.fake),self.now)
        self.assertFalse(self.calls)

    def test_new_clock_and_tampered_request(self):
        from datetime import timedelta
        def draft_at(dt):
            return execute(self.dir,self.reader,Inbox(self.dir),lambda:dt)
        first=draft_at(self.reader.when)
        second=draft_at(self.reader.when+timedelta(seconds=60))
        self.assertEqual(first,second)
        ask=Path(first['request'])
        changed=json.loads(ask.read_text())
        changed['locations'].clear()
        ask.write_bytes(encode(changed))
        with self.assertRaisesRegex(Blocked,'request content changed'):
            draft_at(self.reader.when)
        with self.assertRaisesRegex(Blocked,'outside edition window'):
            draft_at(self.reader.when+timedelta(minutes=91))
        with self.assertRaisesRegex(Blocked,'separate state'):
            execute(self.dir,Public(),Inbox(self.dir),self.now)
        self.assertFalse(list(self.dir.glob('*.shadow.json')))

    def test_no_redirect(self):
        with patch('local_writer.http.client.HTTPConnection') as client:
            conn=client.return_value
            response=conn.getresponse.return_value
            response.status=307
            response.read.return_value=b''
            with self.assertRaises(Blocked):
                local_writer().send('diablo-local',b'{"locations":{"Moraga":{}}}',640,'one')
            client.assert_called_once_with('127.0.0.1',8080,timeout=240)
            self.assertEqual(conn.request.call_count,1)
            self.assertEqual(conn.request.call_args.args[:2],('POST','/v1/chat/completions'))
            self.assertNotIn('Authorization',conn.request.call_args.kwargs['headers'])
            conn.close.assert_called_once()

    def test_transient_and_usage(self):
        prompt=b'{"locations":{"Moraga":{}}}'
        for code in (429,503):
            with self.assertRaises(Temporary):
                local_writer(lambda *a:(code,b'')).send('diablo-local',prompt,640,'id')
        with self.assertRaises(Blocked):
            local_writer(lambda *a:(200,b'{"model":"other"}')).send('diablo-local',prompt,640,'id')

    def test_readonly(self):
        with patch('shadow_run.http.client.HTTPSConnection') as client:
            conn=client.return_value
            res=conn.getresponse.return_value
            res.status=200
            res.read.return_value=encode(dict(object=dict(sha='b'*40)))
            src=Public()
            src.get(src.head('forecast-package'),'index.json')
            self.assertEqual([c.args[0] for c in conn.request.call_args_list],['GET','GET'])
            with self.assertRaises(Blocked):
                src.head('chatgpt-outlooks')
            with self.assertRaises(Blocked):
                src.get('main','index.json')
            self.assertEqual(conn.request.call_count,2)


if __name__=='__main__':
    unittest.main(verbosity=2)
