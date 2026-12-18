"""Transactional offline SQLite pilot for normalized French fuel archives."""
import hashlib
from decimal import Decimal
from intl_fuel_permissions import require_ingestion

def ingest_france(c, data, archive_bytes, object_key):
    source='FR-GOV'
    digest=hashlib.sha256(archive_bytes).hexdigest()
    if data['source_sha256']!=digest or not object_key:
        raise ValueError('Archive provenance mismatch')
    if c.in_transaction or not c.execute('PRAGMA foreign_keys').fetchone()[0]:
        raise ValueError('Require idle connection with foreign keys enabled')
    c.execute('BEGIN IMMEDIATE')
    try:
        require_ingestion(c,source)
        c.execute('INSERT OR IGNORE INTO intl_fuel_archives VALUES (?,?,?,?)',(source,digest,data['retrieved_at'],object_key))
        for s in data['stations']:
            if s['country']!='FR' or not s['station_id'].startswith('FR:'):raise ValueError('Invalid station')
            c.execute('INSERT INTO intl_fuel_stations VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(source_id,station_id) DO NOTHING',(source,s['station_id'],s['country'],s['latitude'],s['longitude'],s['city'],s['postal_code'],s['address']))
        added=0
        for r in data['observations']:
            price=Decimal(str(r['price_eur_litre']))*1000000
            if r['currency']!='EUR' or not price.is_finite() or not 100000<=price<=5000000 or price!=price.to_integral_value():raise ValueError('Invalid price')
            key=(source,r['station_id'],r['fuel'],r['reported_at'])
            old=c.execute('SELECT currency,price_microunits FROM intl_fuel_observations WHERE source_id=? AND station_id=? AND fuel=? AND reported_at=?',key).fetchone()
            if old is not None:
                if tuple(old)!=('EUR',int(price)):raise ValueError('Conflicting observation')
                continue
            c.execute('INSERT INTO intl_fuel_observations VALUES (?,?,?,?,?,?,?)',(*key,'EUR',int(price),digest)); added+=1
        c.commit(); return added
    except BaseException:
        c.rollback(); raise


def ingest_bulletin(c, data, archive_bytes, object_key, retrieved_at):
    from datetime import date, datetime
    source='EU-WOB'
    digest=hashlib.sha256(archive_bytes).hexdigest()
    stamp=datetime.fromisoformat(retrieved_at)
    if stamp.tzinfo is None or data['sha256']!=digest or not object_key:
        raise ValueError('Archive provenance mismatch')
    if c.in_transaction or not c.execute('PRAGMA foreign_keys').fetchone()[0]:
        raise ValueError('Require idle connection with foreign keys enabled')
    c.execute('BEGIN IMMEDIATE')
    try:
        require_ingestion(c,source)
        c.execute('INSERT OR IGNORE INTO intl_fuel_archives VALUES (?,?,?,?)',(source,digest,retrieved_at,object_key))
        added=0
        for r in data['observations']:
            price=Decimal(str(r['price']))*1000000
            if date.fromisoformat(r['date'])>stamp.date() or r['currency']!='EUR' or not price.is_finite() or price<=0 or price!=price.to_integral_value() or price>9223372036854775807:
                raise ValueError('Invalid benchmark')
            key=(source,r['region'],r['fuel'],r['date'],r['tax_basis'])
            old=c.execute('SELECT currency,unit,price_microunits FROM intl_fuel_benchmarks WHERE source_id=? AND region=? AND fuel=? AND observed_date=? AND tax_basis=?',key).fetchone()
            value=('EUR',r['unit'],int(price))
            if old is not None:
                if tuple(old)!=value:raise ValueError('Conflicting benchmark')
                continue
            c.execute('INSERT INTO intl_fuel_benchmarks VALUES (?,?,?,?,?,?,?,?,?)',(*key,*value,digest));added+=1
        c.commit();return added
    except BaseException:
        c.rollback();raise
