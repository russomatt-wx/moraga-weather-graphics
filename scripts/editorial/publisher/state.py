"""Single-host durable state. All money in integer micro-USD, rounded UP."""
import contextlib
import fcntl
import json
import os
import sqlite3
import uuid
from pathlib import Path
from zoneinfo import ZoneInfo

PACIFIC = ZoneInfo("America/Los_Angeles")
MONTH = 2_000_000
SLOT = 32_000  # 62 slots plus $0.016 margin. Never borrow tomorrow's budget.


class Blocked(RuntimeError):
    pass


def require(ok, message):
    if not ok:
        raise Blocked(message)


def amount(tokens, rate):
    # rate in USD per million tokens, represented as integer cents per million
    require(type(tokens) is int and tokens >= 0 and type(rate) is int and rate > 0,
            "invalid usage or price")
    return (tokens * rate + 99) // 100


@contextlib.contextmanager
def locked(path, *, initialize=False):
    """One persistent directory shared by both editions and all retries."""
    root = Path(path)
    if initialize:
        root.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(root.is_dir() and not root.is_symlink() and not root.stat().st_mode & 0o077,
            "need private state directory (0700)")
    with (root / "lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        file = root / "publisher.sqlite"
        if initialize:
            file.touch(mode=0o600, exist_ok=False)
        require(file.is_file() and not file.is_symlink(), "ledger missing, refusing to start")
        db = sqlite3.connect(file.resolve().as_uri() + "?mode=rw", uri=True)
        try:
            db.execute("PRAGMA synchronous=FULL")
            if initialize:
                db.executescript("""
                CREATE TABLE calls(id TEXT PRIMARY KEY, month TEXT, slot TEXT, model TEXT,
                  cap INTEGER, spent INTEGER, input INTEGER, output INTEGER);
                CREATE TABLE records(slot TEXT, name TEXT, value TEXT, PRIMARY KEY(slot,name));
                """)
            require(db.execute("PRAGMA quick_check").fetchone()[0] == "ok", "bad ledger")
            yield State(db)
        finally:
            db.close()


class State:
    def __init__(self, db):
        self.db = db

    def read(self, slot, name, default=None):
        row = self.db.execute("SELECT value FROM records WHERE slot=? AND name=?",
                              (slot, name)).fetchone()
        return json.loads(row[0]) if row else default

    def save(self, slot, name, value):
        with self.db:
            self.db.execute("INSERT OR REPLACE INTO records VALUES(?,?,?)",
                            (slot, name, json.dumps(value, allow_nan=False)))

    def usage(self, month, slot=None):
        # Uncertain requests count at their full reservation until reconciled,
        # even across month boundaries. Billable usage is never inferred as zero.
        sql = "SELECT coalesce(sum(coalesce(spent,cap)),0) FROM calls WHERE "
        if slot is not None:
            return self.db.execute(sql+"slot=?", (slot,)).fetchone()[0]
        return self.db.execute(sql+"month=? OR spent IS NULL", (month,)).fetchone()[0]

    def reserve(self, slot, model, ceiling, now, keys=()):
        month = now.astimezone(PACIFIC).strftime("%Y-%m")
        require(slot.startswith(month) and type(ceiling) is int and ceiling >= 0,
                "invalid budget period or ceiling")
        key = uuid.uuid4().hex
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            require(self.usage(month) + ceiling <= MONTH, "monthly $2 limit")
            require(self.usage(month, slot) + ceiling <= SLOT, "edition allocation exhausted")
            for k in keys:
                attempts = self.read(slot, 'tries/'+k, 0)
                require(attempts < 3, 'attempt limit ' + k)
                self.db.execute("INSERT OR REPLACE INTO records VALUES(?,?,?)",
                                (slot, 'tries/'+k, str(attempts+1)))
            self.db.execute("INSERT INTO calls VALUES(?,?,?,?,?,NULL,NULL,NULL)",
                            (key, month, slot, model, ceiling))
        return key

    def settle(self, key, actual, inputs, outputs):
        require(all(type(i) is int and i >= 0 for i in (actual, inputs, outputs)),
                "invalid provider accounting")
        with self.db:
            row = self.db.execute("UPDATE calls SET spent=?,input=?,output=? "
                                  "WHERE id=? AND spent IS NULL AND cap>=?",
                                  (actual, inputs, outputs, key, actual))
            require(row.rowcount == 1, "untrusted receipt or exceeded reservation")
