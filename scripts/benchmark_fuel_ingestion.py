"""Local-only bulk ingestion benchmark; never connects to Cloudflare."""
import sqlite3,json,time,pathlib,decimal
P=pathlib.Path
def micro(v): return int((decimal.Decimal(str(v))*1000000).to_integral_value())
def main():
    db=P("fuel-pilot.sqlite")
    if db.exists(): raise FileExistsError(db)
    c=sqlite3.connect(db)
    c.execute("PRAGMA foreign_keys=ON")
    for name in ("fuel-international-pilot.sql","fuel-benchmarks-pilot.sql"):
        c.executescript(P(name).read_text(encoding="utf-8-sig"))
    f=json.loads(P("france-daily.json").read_text(encoding="utf-8"))
    e=json.loads(P("eu-history-normalized.json").read_text(encoding="utf-8"))
    t=time.perf_counter()
    with c:
        c.executemany("INSERT INTO intl_fuel_archives VALUES(?,?,?,?)",[
            ("FR-GOV",f["source_sha256"],f["retrieved_at"],"local:france-daily.zip"),
            ("EU-WOB",e["sha256"],"2026-12-18","local:eu-history.xlsx")])
        c.executemany("INSERT INTO intl_fuel_stations VALUES(?,?,?,?,?,?,?,?)",(("FR-GOV",s["station_id"],s["country"],s["latitude"],s["longitude"],s["city"],s["postal_code"],s["address"]) for s in f["stations"]))
        c.executemany("INSERT INTO intl_fuel_observations VALUES(?,?,?,?,?,?,?)",(("FR-GOV",x["station_id"],x["fuel"],x["reported_at"],x["currency"],micro(x["price_eur_litre"]),f["source_sha256"]) for x in f["observations"]))
        c.executemany("INSERT INTO intl_fuel_benchmarks VALUES(?,?,?,?,?,?,?,?,?)",(("EU-WOB",x["region"],x["fuel"],x["date"],x["tax_basis"],x["currency"],x["unit"],micro(x["price"]),e["sha256"]) for x in e["observations"]))
    print("Ingest seconds",round(time.perf_counter()-t,3))
    for table in ("intl_fuel_stations","intl_fuel_observations","intl_fuel_benchmarks"):
        print(table,c.execute("SELECT count(*) FROM "+table).fetchone()[0])
    assert not c.execute("PRAGMA foreign_key_check").fetchall()
    print("Integrity",c.execute("PRAGMA integrity_check").fetchone())
    for sql in ("SELECT observed_date,price_microunits FROM intl_fuel_benchmarks WHERE source_id='EU-WOB' AND region='FR' AND fuel='diesel' ORDER BY observed_date DESC LIMIT 52","SELECT fuel,count(*),avg(price_microunits) FROM intl_fuel_observations WHERE source_id='FR-GOV' AND reported_at>='2026-12-16T00:00:00+00:00' GROUP BY fuel"):
        t=time.perf_counter(); rows=c.execute(sql).fetchall(); print("Query ms",round((time.perf_counter()-t)*1000,3),"rows",len(rows))
    c.close()
    print("Database bytes",db.stat().st_size)
if __name__=="__main__": main()
