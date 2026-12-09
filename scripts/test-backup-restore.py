"""Synthetic restore drill: never downloads backups or accesses production."""
import importlib.util
import tempfile
from pathlib import Path

spec = importlib.util.spec_from_file_location("verify_backup", Path(__file__).with_name("verify-d1-backup.py"))
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
fixture = """
CREATE TABLE customer_accounts(user_id TEXT PRIMARY KEY);
CREATE TABLE yape_orders(id TEXT PRIMARY KEY,user_id TEXT REFERENCES customer_accounts(user_id),product_id INTEGER,cents INTEGER,payment_id TEXT,status TEXT);
CREATE TABLE wallet_adjustments(id TEXT PRIMARY KEY,user_id TEXT REFERENCES customer_accounts(user_id),delta_cent INTEGER);
INSERT INTO customer_accounts VALUES('test-user');
INSERT INTO yape_orders VALUES('topup','test-user',0,1000,'synthetic-1','paid');
INSERT INTO yape_orders VALUES('order','test-user',1,600,'wallet:order','delivered');
INSERT INTO wallet_adjustments VALUES('adjustment','test-user',50);
"""
with tempfile.TemporaryDirectory(prefix="tn-restore-test-") as tmp:
    p = Path(tmp) / "synthetic.sql"
    p.write_text(fixture, encoding="utf-8")
    mod.verify(p)
    bad_cases = [
        "INSERT INTO yape_orders VALUES('dupe','test-user',1,600,'synthetic-1','paid');",
        "INSERT INTO yape_orders VALUES('invalid','test-user',1,-1,'synthetic-2','paid');",
        "INSERT INTO wallet_adjustments VALUES('bad','test-user',1.5);",
        "INSERT INTO wallet_adjustments VALUES('orphan','no-such-user',1);",
        "DROP TABLE wallet_adjustments;",
        "ATTACH DATABASE ':memory:' AS other;"
    ]
    for sql in bad_cases:
        p.write_text(fixture + sql, encoding="utf-8")
        try:
            mod.verify(p)
        except Exception:
            pass
        else:
            raise AssertionError("Invalid synthetic backup passed verification")
print("PASS: isolated restore; rejects duplicate payment, invalid amount, orphan, missing schema and ATTACH.")
