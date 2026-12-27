"""Offline tests of production SQL, with no real transfers or database access."""
import json, re, sqlite3
from pathlib import Path
root=Path(__file__).resolve().parents[1]
source=(root/'functions/_lib/bank-claims.js').read_text()
orders=(root/'functions/api/yape/orders.js').read_text()
auto=(root/'functions/_lib/yape-auto.js').read_text()
def sql(name):
    return json.loads(re.search(r'export const '+name+r'=("(?:\\.|[^"\\])*");',source).group(1))
db=sqlite3.connect(':memory:')
db.executescript("""
CREATE TABLE yape_orders(id TEXT PRIMARY KEY,user_id TEXT,product_id INTEGER,cents INTEGER,created INTEGER,expires INTEGER,status TEXT,code TEXT,submitted INTEGER,payment_id TEXT UNIQUE,bank_ref TEXT UNIQUE);
CREATE TABLE bank_payment_claims(order_id TEXT PRIMARY KEY,method TEXT,sender TEXT,reference TEXT,bank_name TEXT);
CREATE TABLE yape_closed_windows(order_id TEXT PRIMARY KEY,closed_at INTEGER);
CREATE TABLE binance_public_orders(order_id TEXT PRIMARY KEY);
CREATE TABLE binance_owner_pilot(order_id TEXT PRIMARY KEY);
CREATE TABLE yape_security_lock(user_id TEXT PRIMARY KEY,blocked_until INTEGER);
CREATE TABLE yape_manual_claims(payment_id TEXT PRIMARY KEY,bank_ref TEXT UNIQUE);
""")
now=1000000
def order(id,owner='buyer',status='awaiting',expires=now+900000,product=1,cents=1520):
    db.execute("INSERT INTO yape_orders VALUES(?,?,?,?,?,?,?,NULL,NULL,NULL,NULL)",(id,owner,product,cents,now-1000,expires,status))
def submit(id,uid='buyer',ref='ABC123456',amount=1520,bank='Plin'):
    with db:
        a=db.execute(sql('INSERT_CLAIM'),('plin','Pagador Ejemplo',ref,bank,id,uid,amount,now,now,bank,ref,now)).rowcount
        b=db.execute(sql('REVIEW_CLAIM'),(now,id,uid)).rowcount
    return a,b
order('a')
assert submit('a')==(1,1)
assert db.execute("SELECT status,payment_id,bank_ref,code FROM yape_orders WHERE id='a'").fetchone()==('review',None,None,None)
assert submit('a')==(0,0)
order('duplicate')
assert submit('duplicate')==(0,0)
order('wrong-owner')
assert submit('wrong-owner',uid='other',ref='OTHER123')==(0,0)
order('wrong-price')
assert submit('wrong-price',amount=1521,ref='PRICE123')==(0,0)
order('expired',expires=now-1)
assert submit('expired',ref='EXPIRE123')==(0,0)
order('review',status='review')
assert submit('review',ref='REVIEW123')==(0,0)
order('binance');db.execute("INSERT INTO binance_public_orders VALUES('binance')")
assert submit('binance',ref='BINANCE123')==(0,0)
order('wallet');db.execute("INSERT INTO yape_closed_windows VALUES('wallet',?)",(now-1001,))
assert submit('wallet',ref='WALLET123')==(0,0)
order('topup',product=0)
assert submit('topup',ref='TOPUP123')==(0,0)
order('locked',owner='locked-user');db.execute("INSERT INTO yape_security_lock VALUES('locked-user',?)",(now+100,))
assert submit('locked',uid='locked-user',ref='LOCKED123')==(0,0)
assert db.execute("SELECT COUNT(*) FROM bank_payment_claims").fetchone()[0]==1
assert db.execute("SELECT COUNT(*) FROM yape_orders WHERE payment_id IS NOT NULL").fetchone()[0]==0
# Existing approval requires a separate, real recipient-side reference and
# has database uniqueness protections against repeat payment use.
approval=next(line for line in orders.splitlines() if "UPDATE OR IGNORE yape_orders SET status='paid',bank_ref=?,payment_id=?" in line)
approval_sql=json.loads(re.search(r'prepare\(("(?:\\.|[^"\\])*")\)',approval).group(1))
assert db.execute(approval_sql,('RECEIVED123','bank:RECEIVED123','a','RECEIVED123')).rowcount==1
order('second')
assert submit('second',ref='SECOND123')==(1,1)
assert db.execute(approval_sql,('RECEIVED123','bank:RECEIVED123','second','RECEIVED123')).rowcount==0
assert db.execute("SELECT status,payment_id FROM yape_orders WHERE id='second'").fetchone()==('review',None)
assert "OR EXISTS(SELECT 1 FROM bank_payment_claims b WHERE b.order_id=o.id)" in orders
assert "AND NOT EXISTS(SELECT 1 FROM bank_payment_claims b WHERE b.order_id=yape_orders.id)" in auto
print('PASS: bank claim review-only, deduplication, account, price, time, lock, wallet/Binance isolation, and duplicate recipient payment protection.')
