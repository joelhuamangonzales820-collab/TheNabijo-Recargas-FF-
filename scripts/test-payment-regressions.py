"""Offline SQLite regression tests. Never connects to D1 or providers."""
import json
import re
import sqlite3
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
orders = (ROOT / "functions/api/yape/orders.js").read_text()
auto = (ROOT / "functions/_lib/yape-auto.js").read_text()
ciru = (ROOT / "functions/api/ciru.js").read_text()

def literal(source, name):
    return json.loads(re.search(r'\bconst '+name+r'=("(?:\\.|[^"\\])*");', source).group(1))

def trigger(source, name):
    # The JavaScript SQL string for these triggers is either one literal or
    # a literal with the shared clock expression interpolated.
    line = next(x for x in source.splitlines() if 'CREATE TRIGGER IF NOT EXISTS '+name+' ' in x)
    expr = re.search(r'db\.prepare\((.*?)\)(?:\.run\(\))?[,;]?', line)
    # Use the complete quoted SQL segments; the closing parentheses in SQL
    # are inside the strings and must not terminate the extraction.
    parts = re.findall(r'"(?:\\.|[^"\\])*"', line)
    if name == 'yape_close_paid_window':
        return literal(auto, 'clock').join(json.loads(p) for p in parts)
    assert len(parts) == 1, name
    return json.loads(parts[0])

db = sqlite3.connect(':memory:')
db.executescript("""
CREATE TABLE yape_orders(id TEXT PRIMARY KEY,user_id TEXT,product_id INTEGER,cents INTEGER,created INTEGER,expires INTEGER,status TEXT,code TEXT,submitted INTEGER,payment_id TEXT UNIQUE,bank_ref TEXT UNIQUE);
CREATE TABLE yape_inbox(id TEXT PRIMARY KEY,cents INTEGER,code TEXT,received INTEGER,status TEXT);
CREATE TABLE yape_cancel_audit(order_id TEXT PRIMARY KEY,cancelled_at INTEGER);
CREATE TABLE yape_closed_windows(order_id TEXT PRIMARY KEY,closed_at INTEGER NOT NULL);
CREATE TABLE ciru_recovery(order_id TEXT PRIMARY KEY,attempted INTEGER,error TEXT);
CREATE TABLE bank_payment_claims(order_id TEXT PRIMARY KEY);
""")
for source, name in [(auto,'yape_close_paid_window'),(auto,'yape_payment_consume'),(auto,'yape_payment_immutable'),(ciru,'ciru_enqueue_paid_v1')]:
    db.execute(trigger(source,name))

amount_free = literal(orders, 'amountFree')
match = literal(auto, 'match')
overlap = literal(auto, 'overlap')
line = next(x for x in auto.splitlines() if 'const sql="UPDATE OR IGNORE yape_orders SET status=' in x)
expr = line.strip().removeprefix('const sql=').removesuffix(';')
# Only concatenate JS string literals and the two named SQL constants.
tokens = re.findall(r'"(?:\\.|[^"\\])*"|\bmatch\b|\boverlap\b', expr)
approve = ''.join(json.loads(t) if t.startswith('"') else {'match':match,'overlap':overlap}[t] for t in tokens)
now = int(time.time()*1000)-5000

def free(t,c=350):
    return db.execute('SELECT '+amount_free,(c,t,t)).fetchone()[0]

def order(id,t,c=350,product=1):
    db.execute('INSERT INTO yape_orders VALUES(?,?,?,?,?,?,?,?,?,?,?)',(id,id,product,c,t,t+900000,'review','123',t+1,None,None))

def inbox(id,t,c=350):
    db.execute('INSERT INTO yape_inbox VALUES(?,?,?,?,?)',(id,c,'123',t,'review'))

assert free(now)==1
order('a',now)
assert free(now+1)==0 and free(now+1,400)==1
inbox('pa',now+2)
assert db.execute(approve,('a',)).rowcount==1
closed=db.execute("SELECT closed_at FROM yape_closed_windows WHERE order_id='a'").fetchone()[0]
assert free(closed+1)==1
assert db.execute("SELECT status FROM yape_inbox WHERE id='pa'").fetchone()[0]=='used'
assert db.execute("SELECT COUNT(*) FROM ciru_recovery WHERE order_id='a'").fetchone()[0]==1
order('b',closed+2)
inbox('pb',closed+4)
assert db.execute(approve,('b',)).rowcount==1
assert db.execute(approve,('b',)).rowcount==0
order('c',closed+100,400)
db.execute("UPDATE yape_orders SET status='cancelled' WHERE id='c'")
db.execute('INSERT INTO yape_cancel_audit VALUES(?,?)',('c',closed+110))
assert free(closed+111,400)==1
order('d',closed+100,500)
db.execute('INSERT INTO yape_closed_windows VALUES(?,?)',('d',closed+99))
assert free(closed+101,500)==1
order('e',closed+102,500)
inbox('pe',closed+103,500)
assert db.execute(approve,('e',)).rowcount==1
order('f',closed+200,600)
order('g',closed+201,600)
inbox('pf',closed+202,600)
assert db.execute(approve,('f',)).rowcount==0
try:
    db.execute("UPDATE yape_orders SET payment_id='other' WHERE id='a'")
except sqlite3.IntegrityError:
    pass
else:
    raise AssertionError('Payment assignment changed')
print('PASS: same-amount checkout, cancellation, wallet-only windows, ambiguity, immutable payment and atomic delivery queue.')


# Exercise the actual production wallet debit SQL, not a mock checkout.
import concurrent.futures
import tempfile
balance_expr = literal(orders, 'balanceSQL')
account_line = next(x for x in orders.splitlines() if x.startswith('const accountBalanceSQL='))
def interpolate(line, variables):
    return ''.join(json.loads(t) if t.startswith('"') else variables[t]
                   for t in re.findall(r'"(?:\\.|[^"\\])*"|\b(?:balanceSQL|accountBalanceSQL|unlockedSQL)\b', line))
account_sql = interpolate(account_line.split('=', 1)[1], {'balanceSQL': balance_expr})
debit_line = next(x for x in orders.splitlines() if 'const debit=await env.DB.prepare("UPDATE OR IGNORE yape_orders' in x and 'product_id>0' in x)
# Resolve the same Binance selection expression used by production wallet debit.
binance_source = (ROOT / 'functions/_lib/binance-state.js').read_text()
binance_line = next(x for x in binance_source.splitlines() if x.startswith('export const binanceSelected='))
binance_sql = ''.join(json.loads(t) if t.startswith('"') else 'yape_orders'
                      for t in re.findall(r'"(?:\\.|[^"\\])*"|\balias\b', binance_line.split('=>',1)[1]))
debit_expr = debit_line.split('.prepare(', 1)[1].split('.bind(', 1)[0].replace("binanceSelected('yape_orders')", json.dumps(binance_sql))
debit_sql = interpolate(debit_expr, {
    'accountBalanceSQL': account_sql, 'unlockedSQL': literal(orders, 'unlockedSQL')
})
with tempfile.TemporaryDirectory(prefix='tn-wallet-test-') as tmp:
    filename = str(Path(tmp) / 'wallet.sqlite')
    with sqlite3.connect(filename) as w:
        w.executescript("""
CREATE TABLE yape_orders(id TEXT PRIMARY KEY,user_id TEXT,product_id INTEGER,cents INTEGER,created INTEGER,expires INTEGER,status TEXT,code TEXT,submitted INTEGER,payment_id TEXT UNIQUE,bank_ref TEXT UNIQUE);
CREATE TABLE wallet_adjustments(user_id TEXT,delta_cent INTEGER);
CREATE TABLE store_stock(stock_group TEXT PRIMARY KEY,paused INTEGER);
CREATE TABLE binance_public_orders(order_id TEXT PRIMARY KEY);
CREATE TABLE binance_owner_pilot(order_id TEXT PRIMARY KEY);
CREATE TABLE yape_security_lock(user_id TEXT PRIMARY KEY,blocked_until INTEGER);
CREATE TABLE ciru_recovery(order_id TEXT PRIMARY KEY,attempted INTEGER,error TEXT);
CREATE INDEX yape_orders_amount_expiry ON yape_orders(cents,expires);
""")
        w.execute(trigger(ciru, 'ciru_enqueue_paid_v1'))
        w.execute("INSERT INTO wallet_adjustments VALUES('buyer',1000)")
        w.execute("INSERT INTO wallet_adjustments VALUES('other',1000)")
        for k in range(16):
            w.execute("INSERT INTO yape_orders VALUES(?,?,?,?,?,?,?,?,?,?,?)",(str(k),'buyer',1,600,now,now+900000,'awaiting',None,None,None,None))
        w.execute("INSERT INTO yape_orders VALUES(?,?,?,?,?,?,?,?,?,?,?)",('expired','buyer',1,100,now-1000,now-1,'awaiting',None,None,None,None))
    def buy(order_id, buyer='buyer', cents=600, timestamp=now):
        with sqlite3.connect(filename, timeout=10) as conn:
            return conn.execute(debit_sql,('wallet:'+order_id,order_id,buyer,cents,timestamp,buyer,buyer,cents,'diamonds',buyer,timestamp)).rowcount
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        winners = list(pool.map(buy, map(str, range(16))))
    assert sum(winners)==1, 'Concurrent purchases overspent wallet'
    assert buy(str(winners.index(1)))==0, 'Duplicate debit'
    assert buy('expired',cents=100)==0, 'Expired order was debited'
    assert buy(str((winners.index(1)+1)%16),buyer='other')==0, 'Cross-account debit'
    with sqlite3.connect(filename) as w:
        assert w.execute('SELECT '+account_sql,('buyer','buyer')).fetchone()[0]==400
        assert w.execute('SELECT '+account_sql,('other','other')).fetchone()[0]==1000
        assert w.execute("SELECT COUNT(*) FROM ciru_recovery").fetchone()[0]==1
        w.execute("INSERT INTO wallet_adjustments VALUES('buyer',1000)")
        w.execute("INSERT INTO store_stock VALUES('diamonds',1)")
    loser = str((winners.index(1)+1)%16)
    assert buy(loser)==0, 'Paused stock allowed debit'
    with sqlite3.connect(filename) as w:
        w.execute("UPDATE store_stock SET paused=0")
        w.execute("INSERT INTO yape_security_lock VALUES('buyer',?)",(now+100000,))
    assert buy(loser)==0, 'Security lock allowed debit'
print('PASS: 16 concurrent wallet debits, account isolation, expiration, stock and security lock.')

# Include the interbank claim invariants in the normal CI payment regression run.
import runpy
runpy.run_path(str(ROOT / 'scripts/test-bank-claims.py'), run_name='__main__')
