"""N70 source-only review: EIA state generation/capacity workbooks. No public data write."""
import hashlib, io, json, zipfile
from collections import Counter, defaultdict
from urllib.request import Request, urlopen
from urllib.parse import urlsplit
from openpyxl import load_workbook

BASE = "https://www.eia.gov/electricity/data/state/"
FILES = {"annual_generation": "annual_generation_state.xlsx",
         "monthly_generation": "generation_monthly.xlsx",
         "annual_capacity": "existcapacity_annual.xlsx"}
MAX = 70_000_000

def audit(kind, filename):
    with urlopen(Request(BASE + filename, headers={"User-Agent": "Nordl Energy research (https://energy.nordl.dev/)", "Accept-Encoding": "identity"}), timeout=90) as response:
        if response.status != 200 or urlsplit(response.geturl()).hostname not in ("www.eia.gov", "eia.gov"):
            raise ValueError("unexpected source")
        raw = response.read(MAX + 1)
        modified = response.headers.get("Last-Modified")
    if not 0 < len(raw) <= MAX:
        raise ValueError("source size")
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        if sum(x.file_size for x in archive.infolist()) > 600_000_000:
            raise ValueError("uncompressed source size")
    wb = load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
    found = []
    try:
        for ws in wb:
            header = None
            preview = []
            cats = Counter()
            sectors = Counter()
            states = defaultdict(set)
            dates = defaultdict(set)
            counts = Counter()
            total = 0
            samples = []
            for row in ws.iter_rows(values_only=True):
                total += 1
                if total > 1_100_000:
                    raise ValueError("row limit")
                if header is None:
                    labels = [str(x or "").strip() for x in row]
                    if len(preview) < 12:
                        preview.append(labels[:24])
                    folded = [" ".join(x.casefold().split()) for x in labels]
                    def locate(test):
                        return next((i for i, x in enumerate(folded) if test(x)), None)
                    idx = {"year": locate(lambda x: x == "year" or x.startswith("year ")),
                           "state": locate(lambda x: x == "state" or x.startswith("state ")),
                           "fuel": locate(lambda x: "energy source" in x or x in ("fuel", "fuel type", "fuel source", "primary fuel")),
                           "sector": locate(lambda x: "producer" in x or "sector" in x),
                           "month": locate(lambda x: x == "month")}
                    if all(idx[k] is not None for k in ("year", "state", "fuel", "sector")):
                        header = labels
                        print("EIA_STATE_HEADER " + json.dumps({"kind": kind, "sheet": ws.title, "row": total, "labels": labels, "indices": idx}), flush=True)
                    elif total >= 30:
                        break
                    continue
                def get(key):
                    i = idx[key]
                    return row[i] if i is not None and i < len(row) else None
                fuel = str(get("fuel") or "").strip()
                sector = str(get("sector") or "").strip()
                state = str(get("state") or "").strip()
                year = get("year")
                if not fuel or not state or not year:
                    continue
                cats[fuel] += 1
                sectors[sector] += 1
                if not any(x in fuel.casefold() for x in ("wind", "solar", "photovoltaic")):
                    continue
                states[fuel].add(state)
                dates[fuel].add((int(year), int(get("month") or 0)))
                counts[fuel] += 1
                if len(samples) < 6:
                    samples.append(list(row))
            if not header:
                print("EIA_STATE_UNRECOGNIZED " + json.dumps({"kind":kind,"sheet":ws.title,"preview":preview}),flush=True)
            if header:
                found.append({"sheet": ws.title, "sourceRows": total, "fuelLabels": dict(cats), "producerLabels": dict(sectors), "renewableRows": dict(counts), "stateLabels": {k: sorted(v) for k,v in states.items()}, "periodCounts": {k: len(v) for k,v in dates.items()}, "periodBounds": {k: [min(v), max(v)] for k,v in dates.items()}, "samples": samples})
    finally:
        wb.close()
    if not found or not any(x["renewableRows"] for x in found):
        raise ValueError("no recognized renewable rows; inspect actual workbook schema")
    print("EIA_STATE_REVIEW " + json.dumps({"kind":kind,"url":BASE+filename,"bytes":len(raw),"sha256":hashlib.sha256(raw).hexdigest(),"lastModified":modified,"sheets":found},default=str),flush=True)

if __name__ == "__main__":
    for kind, filename in FILES.items():
        audit(kind, filename)
