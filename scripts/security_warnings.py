"""Official warnings about industrial control equipment that name the energy sector: data/security-warnings-v1.json.

Source: CISA (US), public CSAF files at github.com/cisagov/CSAF (TLP:CLEAR, free to share) and the list of weaknesses known to be used in
attacks (CC0). Only facts and a link are kept: number, date, product name, highest CVSS score, number of weaknesses, and how many of them are
on the list. The advice itself, and any text a maker has written, stays with CISA.

  git clone --depth 1 --filter=blob:none --sparse https://github.com/cisagov/CSAF.git DIR
  git -C DIR sparse-checkout set csaf_files/OT/white/2025 csaf_files/OT/white/2026
  python scripts/security_warnings.py --source DIR
"""
import argparse, json, re, urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "security-warnings-v1.json"
KEV = "https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json"  # CISA's own copy
DAYS = 365
NUMBER = re.compile(r"ICSM?A-\d\d-\d{3}-\d\d[A-Z]?")
SECTORS = "Critical infrastructure sectors"


def sectors(document):
    for note in document.get("notes", []):
        if str(note.get("title", "")).strip().lower() == SECTORS.lower():
            return [s.strip() for s in str(note.get("text", "")).split(",") if s.strip()]
    return []


def score(vulnerabilities):
    """The highest CVSS 3 or 4 base score, or None when the file gives none. Missing is never zero."""
    found = []
    for v in vulnerabilities:
        for s in v.get("scores", []):
            n = (s.get("cvss_v3") or {}).get("baseScore")
            if isinstance(n, (int, float)):
                found.append(n)
        for m in v.get("metrics", []):
            for key in ("cvss_v3", "cvss_v4"):
                n = ((m.get("content") or {}).get(key) or {}).get("baseScore")
                if isinstance(n, (int, float)):
                    found.append(n)
    return max(found) if found else None


def row(doc, exploited):
    """One warning, or None when it does not name energy or is not a finished CISA notice."""
    d = doc.get("document", {})
    track = d.get("tracking", {})
    number, day = str(track.get("id", "")), str(track.get("initial_release_date", ""))[:10]
    label = ((d.get("distribution") or {}).get("tlp") or {}).get("label")
    if not NUMBER.fullmatch(number) or label not in ("WHITE", "CLEAR") or "Energy" not in sectors(d):
        return None
    date.fromisoformat(day)
    cves = sorted({v["cve"] for v in doc.get("vulnerabilities", []) if v.get("cve")})
    return {"id": number, "date": day, "updated": str(track.get("current_release_date", ""))[:10], "product": " ".join(str(d.get("title", "")).split())[:140],
            "score": score(doc.get("vulnerabilities", [])), "weaknesses": len(cves), "used": [c for c in cves if c in exploited],
            "url": f"https://www.cisa.gov/news-events/ics-{'medical-' if number.startswith('ICSMA') else ''}advisories/{number.lower()}"}


def build(files, exploited, today):
    start = (today - timedelta(days=DAYS)).isoformat()
    rows, broken = {}, 0
    for path in files:
        try:
            r = row(json.loads(Path(path).read_text(encoding="utf-8")), exploited)
        except (ValueError, KeyError, TypeError, AttributeError):
            broken += 1
            continue
        if r and start <= r["date"] <= today.isoformat():
            rows[r["id"]] = r
    return sorted(rows.values(), key=lambda r: (r["date"], r["id"]), reverse=True), broken


def much_smaller(rows, last):
    """True when a file is so much shorter than the last one that something is wrong with the source or with our reading."""
    return len(rows) < .7 * len(last)


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--source", type=Path, required=True)
    a.add_argument("--kev", type=Path)
    a.add_argument("--out", type=Path, default=OUT)
    args = a.parse_args()
    if args.kev:
        kev = json.loads(args.kev.read_text(encoding="utf-8"))
    else:
        with urllib.request.urlopen(urllib.request.Request(KEV, headers={"User-Agent": "Mozilla/5.0 (compatible; energy-data)"}), timeout=60) as r:
            kev = json.load(r)
    exploited = {v["cveID"] for v in kev["vulnerabilities"]}
    if len(exploited) < 1000:
        raise SystemExit("The list of used weaknesses is too short; nothing written")
    now = datetime.now(timezone.utc)
    files = sorted((args.source / "csaf_files" / "OT" / "white").glob("*/icsa-*.json")) + sorted((args.source / "csaf_files" / "OT" / "white").glob("*/icsma-*.json"))
    rows, broken = build(files, exploited, now.date())
    if len(rows) < 50 or broken > len(files) * .02:
        raise SystemExit(f"Too few warnings ({len(rows)}) or too many unreadable files ({broken} of {len(files)}); nothing written")
    last = json.loads(args.out.read_text(encoding="utf-8"))["rows"] if args.out.exists() else []
    if much_smaller(rows, last):
        raise SystemExit(f"{len(rows)} warnings, and {len(last)} the last time; nothing written")
    doc = {"schemaVersion": 1, "generated": now.replace(microsecond=0).isoformat(), "days": DAYS, "listDate": kev.get("dateReleased", "")[:10],
           "source": "CISA (US Cybersecurity and Infrastructure Security Agency)", "sourceUrl": "https://github.com/cisagov/CSAF",
           "licence": "Warnings: TLP:CLEAR, free to share. Known exploited list: CC0 1.0", "rows": rows}
    args.out.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(len(files), "files,", broken, "unreadable,", len(rows), "warnings,", sum(bool(r["used"]) for r in rows), "with a weakness known to be used")


if __name__ == "__main__":
    main()
