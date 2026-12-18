"""Normalize a previously downloaded French archive without network access."""
import argparse
import json
import os
from pathlib import Path
from datetime import datetime
from france_fuel import normalize

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("archive",type=Path)
    p.add_argument("output",type=Path)
    p.add_argument("--price-scale",type=int,choices=[1,1000],required=True)
    p.add_argument("--retrieved-at",required=True)
    a=p.parse_args()
    if a.archive.stat().st_size>64*1024*1024:
        p.error("Archive exceeds pilot size limit")
    if a.output.exists():
        p.error("Output already exists; refusing overwrite")
    result=normalize(a.archive.read_bytes(),price_scale=a.price_scale,retrieved_at=datetime.fromisoformat(a.retrieved_at))
    # Exclusive creation prevents overwrite on Windows and Linux.
    payload=json.dumps(result,ensure_ascii=False,allow_nan=False)
    with a.output.open('x',encoding='utf-8') as f:
        f.write(payload)
        f.flush()
        os.fsync(f.fileno())
    print(json.dumps({"stations":len(result["stations"]),"observations":len(result["observations"]),"sha256":result["source_sha256"]}))

if __name__=="__main__":
    main()
