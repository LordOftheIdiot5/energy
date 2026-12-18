"""Offline EU Weekly Oil Bulletin price workbook normalization."""
import hashlib
import re
import math
from datetime import datetime
from pathlib import Path
import openpyxl

def normalize(path):
    path=Path(path)
    if path.stat().st_size>32*1024*1024:
        raise ValueError("Workbook exceeds pilot limit")
    w=openpyxl.load_workbook(path,read_only=True,data_only=True)
    rows=[]
    seen=set()
    try:
        for sheet,kind,marker in [("Prices with taxes","inclusive","with"),("Prices wo taxes","exclusive","wo")]:
            it=w[sheet].iter_rows(values_only=True)
            headers=next(it); next(it); units=next(it)
            columns=[]
            for i,h in enumerate(headers):
                m=re.fullmatch(r"([A-Z]{2,3})_price_"+marker+r"_tax_(euro95|diesel|heating_oil|fuel_oil_1|fuel_oil_2|LPG)",str(h))
                if not m: continue
                unit=units[i]
                if unit not in ("1000 l","t"):
                    raise ValueError(f"Unknown unit: {unit}")
                columns.append((i,m.group(1),m.group(2),unit))
            if not columns: raise ValueError("Missing price columns")
            for row in it:
                if not isinstance(row[0],datetime): continue
                date=row[0].date().isoformat()
                for i,region,fuel,unit in columns:
                    v=row[i]
                    if not isinstance(v,(int,float)) or isinstance(v,bool) or not math.isfinite(v) or v<=0: continue
                    key=(date,region,fuel,kind)
                    if key in seen: raise ValueError("Duplicate price record")
                    seen.add(key)
                    rows.append(dict(date=date,region=region,fuel=fuel,tax_basis=kind,currency="EUR",unit="litre" if unit=="1000 l" else "tonne",price=v/1000 if unit=="1000 l" else v))
    finally:
        w.close()
    if not rows: raise ValueError("Empty workbook")
    return dict(source="European Commission Weekly Oil Bulletin",sha256=hashlib.sha256(path.read_bytes()).hexdigest(),observations=rows)
