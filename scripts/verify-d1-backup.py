#!/usr/bin/env python3
"""Restore a trusted D1 SQL export into a temporary local SQLite database.
Never print records, schema details, paths, counts or exception text to CI logs.
This is not a production restore or a D1 compatibility certification.
"""
import sqlite3
import sys
import tempfile
from pathlib import Path

REQUIRED = {
    "customer_accounts": {"user_id"},
    "yape_orders": {"id", "user_id", "product_id", "cents", "payment_id", "status"},
    "wallet_adjustments": {"id", "user_id", "delta_cent"},
}
def verify(sql_path):
    with tempfile.TemporaryDirectory(prefix="restore-") as tmp:
        db = sqlite3.connect(str(Path(tmp) / "isolated.sqlite"))
        try:
            # No cloud access or external extensions; disallow attach/detach.
            def authorize(action, arg1, arg2, dbname, source):
                if action in (sqlite3.SQLITE_ATTACH, sqlite3.SQLITE_DETACH):
                    return sqlite3.SQLITE_DENY
                if action == sqlite3.SQLITE_FUNCTION and (arg2 or "").lower() == "load_extension":
                    return sqlite3.SQLITE_DENY
                return sqlite3.SQLITE_OK
            db.set_authorizer(authorize)
            db.executescript(Path(sql_path).read_text(encoding="utf-8-sig"))
            if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
                raise ValueError("integrity")
            if db.execute("PRAGMA foreign_key_check").fetchone() is not None:
                raise ValueError("foreign key")
            for table, columns in REQUIRED.items():
                actual = {row[1] for row in db.execute("PRAGMA table_info(" + table + ")")}
                if not columns.issubset(actual):
                    raise ValueError("required schema")
            if db.execute("SELECT 1 FROM yape_orders WHERE payment_id IS NOT NULL GROUP BY payment_id HAVING COUNT(*)>1 LIMIT 1").fetchone():
                raise ValueError("duplicate payment")
            if db.execute("SELECT 1 FROM yape_orders WHERE typeof(cents)<>'integer' OR cents<=0 LIMIT 1").fetchone():
                raise ValueError("invalid payment amount")
            if db.execute("SELECT 1 FROM wallet_adjustments WHERE typeof(delta_cent)<>'integer' LIMIT 1").fetchone():
                raise ValueError("invalid adjustment")
            # Exercise the same ledger calculation used by the store.
            db.execute("""WITH movements AS (
              SELECT user_id,CASE WHEN product_id=0 AND status='paid' THEN cents
              WHEN product_id>0 AND status IN ('paid','delivered') AND payment_id LIKE 'wallet:%' THEN -cents ELSE 0 END AS delta
              FROM yape_orders UNION ALL SELECT user_id,delta_cent FROM wallet_adjustments
            ) SELECT user_id,SUM(delta) FROM movements GROUP BY user_id""").fetchall()
        finally:
            db.close()

if __name__ == "__main__":
    try:
        if len(sys.argv)!=2:
            raise ValueError("arguments")
        verify(sys.argv[1])
    except Exception:
        print("Restauración local no verificada. Revisar en entorno privado.", file=sys.stderr)
        sys.exit(1)
    print("Restauración local aislada e integridad verificadas.")
