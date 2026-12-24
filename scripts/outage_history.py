"""Official outage figures per area and year -> data/outage-history-v1.json.

How long (minutes per customer in a year) and how often (times per customer) the power was out, as published by the
authorities. Every figure is a reported yearly average, not live and not estimated. Only the US state averages are
calculated here, from the figures each utility reported. Definitions differ between
sources, so each row names its definition and rows with different definitions must not be compared.

  python scripts/outage_history.py --cache DIR     download what is missing in DIR, build and write the file
  python scripts/outage_history.py --findings      print which areas stand out, from the file already written

Needs openpyxl and pypdf. Run by hand once a year; no workflow runs it.
"""
import argparse, io, json, re, statistics, sys, time, unicodedata, urllib.parse, urllib.request, zipfile
from pathlib import Path
import outage_history_norway as norway
import outage_history_norway_companies as companies

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data/outage-history-v1.json"
REVIEWED = "2026-12-23"
EI = "https://ei.entryscape.net/rowstore/dataset/5e724427-c4b1-4771-9850-3dff3db48870"
FI = "https://energiavirasto.fi/verkkotoiminnan-julkaisut"
EIA = "https://www.eia.gov/electricity/data/eia861/"
CEER = "https://www.ceer.eu/wp-content/uploads/2026/11/GA205_05-1_Benchmark-report-on-the-quality-of-supply-FINAL.pdf"
UNSTATED = "No reuse terms found for this publication"

SOURCES = [
    dict(id="nve", name="NVE/RME, Avbrotsstatistikk", url="https://www.nve.no/reguleringsmyndigheten/publikasjoner-og-data/statistikk/avbrotsstatistikk/",
         licence=UNSTATED + " (other NVE data sets are under NLOD)", licenceClear=False, credit="Source: NVE/RME"),
    dict(id="nve-2018", name="NVE report 29/2019, Avbrotsstatistikk 2018", url="https://publikasjoner.nve.no/rapport/2019/rapport2019_29.pdf",
         licence=UNSTATED + " (other NVE data sets are under NLOD)", licenceClear=False, credit="Source: NVE"),
    dict(id="ei", name="Energimarknadsinspektionen, Avbrottsindikatorer elnät per kommun", url="https://www.dataportal.se/datasets/174_1308",
         licence="CC0 1.0", licenceClear=True, credit="Source: Energimarknadsinspektionen (Ei)"),
    dict(id="energiavirasto", name="Energiavirasto, technical key figures for electricity networks", url=FI,
         licence=UNSTATED, licenceClear=False, credit="Source: Energiavirasto"),
    dict(id="energinet-2024", name="Energinet, Redegørelse for elforsyningssikkerhed 2024, appendix 1", url="https://energinet.dk/media/xvtdshtv/bilag-1-afbrudsstatistik-1.pdf",
         licence=UNSTATED, licenceClear=False, credit="Source: Energinet, from ELFAS (Green Power Denmark)"),
    dict(id="energinet-2025", name="Energinet, Redegørelse for elforsyningssikkerhed 2025", url="https://energinet.dk/media/slxh4ipm/hovedrapport-redegorelse-for-elforsyningssikkerhed-2025.pdf",
         licence=UNSTATED, licenceClear=False, credit="Source: Energinet, from ELFAS (Green Power Denmark)"),
    dict(id="ceer", name="CEER Benchmarking Report 7.1 (C26-EQS-110-03), 5 November 2026", url=CEER,
         licence=UNSTATED, licenceClear=False, credit="Source: Council of European Energy Regulators (CEER)"),
    dict(id="eia", name="U.S. EIA, Form EIA-861, reliability by utility", url=EIA,
         licence="Public domain (https://www.eia.gov/about/copyrights_reuse.php)", licenceClear=True, credit="Source: U.S. Energy Information Administration"),
]
DEFINITIONS = {
    "no-long-all": "Norway: cuts over 3 minutes, announced and unannounced, extreme weather included, per customer. New reporting rules from 2019.",
    "no-long-all-company": "Norway, per grid company: cuts over 3 minutes, announced and unannounced, extreme weather included, per customer of the company. Names as in the year's report; a company that merged or changed name starts a new series.",
    "no-long-all-before-2019": "Norway: cuts over 3 minutes, announced and unannounced, extreme weather included, per customer. Older reporting rules: NVE says years before 2019 are not directly comparable with later ones.",
    "se-long-unplanned": "Sweden: unannounced cuts over 3 minutes, from faults in the local grid and the grids above it, per customer.",
    "fi-mv-unplanned": "Finland: lasting unplanned cuts from faults in the medium-voltage grid only, weighted by the customers' yearly energy, not by number of customers. Hours in the source, minutes here.",
    "dk-all-grids": "Denmark: unwanted cuts in the distribution and transmission grids together, per customer, storms included, rounded to whole minutes.",
    "ceer-unplanned-all": "Europe: unplanned cuts, exceptional events included, per customer. Each country's own rules for what counts, so compare between countries with care.",
    "ceer-unplanned-normal": "Europe: unplanned cuts, exceptional events left out, per customer. Each country decides what is exceptional, so compare between countries with care.",
    "us-all": "United States: cuts that are not momentary (over 5 minutes under the IEEE method), major event days included, per customer. State average calculated here from the utilities' reported figures, weighted by customers.",
    "us-normal": "United States: cuts that are not momentary (over 5 minutes under the IEEE method), major event days left out, per customer. State average calculated here from the utilities' reported figures, weighted by customers.",
}
# One scale per definition: five steps, dark to bright on the dark map. "breaks" are the four values between the steps.
# One hue per group and no red or green, because more outages is a fact about an area, not a verdict on it.
VIOLET, BLUE, TEAL, MAGENTA, OCHRE = (["#572e9d", "#7550c2", "#9875ea", "#baa3fe", "#ddd4ff"], ["#014f8a", "#006ebe", "#3a93e6", "#75baff", "#c0deff"],
    ["#05585f", "#037a84", "#2ca0ac", "#5ac7d2", "#a3e9f1"], ["#7d1c6f", "#a14090", "#c865b5", "#f18adc", "#ffc6f1"], ["#654702", "#8c6306", "#b88513", "#dfaa47", "#fbd595"])
SCALES = {
    "no-long-all": dict(label="Norway: cuts over 3 min, planned work and storms counted", colours=VIOLET, minutes=[75, 100, 150, 250], times=[1, 1.5, 2, 3]),
    "no-long-all-company": dict(label="Norway, grid companies: cuts over 3 min, all causes", colours=VIOLET, minutes=[90, 150, 230, 400], times=[1.4, 1.9, 2.6, 4]),
    "se-long-unplanned": dict(label="Sweden: unplanned cuts over 3 min, storms counted", colours=BLUE, minutes=[30, 60, 120, 240], times=[.5, 1, 2, 4]),
    "fi-mv-unplanned": dict(label="Finland: unplanned cuts, medium-voltage grid only", colours=TEAL, minutes=[10, 30, 60, 120], times=[.25, 1, 2, 4]),
    "ceer-unplanned-all": dict(label="Europe: unplanned cuts, extreme events counted", colours=MAGENTA, minutes=[30, 60, 120, 300], times=[.5, 1, 2, 5]),
    "ceer-unplanned-normal": dict(label="Europe: unplanned cuts, extreme events left out", colours=MAGENTA, minutes=[25, 50, 100, 400], times=[.4, 1, 1.5, 5]),
    "us-all": dict(label="US: cuts over about 5 min, major storms counted", colours=OCHRE, minutes=[120, 200, 300, 500], times=[1, 1.25, 1.5, 2]),
    "us-normal": dict(label="US: cuts over about 5 min, major storms left out", colours=OCHRE, minutes=[75, 100, 150, 200], times=[.75, 1, 1.25, 1.75]),
}
UNKNOWN = "#5b6673"
CEER_NAMES = dict(zip("AL AT BA BE BG CH CY CZ DE DK EE EL ES FI FR GB GE HR HU IE IS IT KS LT LU LV MD ME MK MT NL NO PL PT RO RS SE SI UA".split(),
    "Albania|Austria|Bosnia and Herzegovina|Belgium|Bulgaria|Switzerland|Cyprus|Czechia|Germany|Denmark|Estonia|Greece|Spain|Finland|France|Great Britain|Georgia|Croatia|Hungary|Ireland|Iceland|Italy|Kosovo|Lithuania|Luxembourg|Latvia|Moldova|Montenegro|North Macedonia|Malta|Netherlands|Norway|Poland|Portugal|Romania|Serbia|Sweden|Slovenia|Ukraine".split("|")))
ISO = {"EL": "GR", "KS": "XK"}
STATES = dict(zip("AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(),
    "Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|District of Columbia|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming".split("|")))


def number(value, digits):
    """A published number, or None when the source has a blank or a dot. Swedish files write ',5' for 0.5."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, str):
        value = "".join(value.split()).replace(",", ".")
        if value in ("", ".", "-"):
            return None
    return round(float(value), digits)


def row(ident, name, country, level, year, minutes, times, definition, source, energy=None):
    return dict(id=ident, name=name, country=country, level=level, geo=None, year=int(year), minutes=minutes, times=times,
                energyNotSupplied=energy, definition=definition, source=source)


def company(name):
    return "NO-company-" + slug(name.lower().replace("ø", "o").replace("æ", "ae"))


def norwegian():
    norway.check()
    out = [row("NO", "Norway", "NO", "country", y, m, t, "no-long-all-before-2019", "nve-2018", e) for y, t, m, e in norway.OLDER]
    for year, code, name, times, minutes, _, planned, unplanned in norway.rows():
        out.append(row("NO-" + code if code else "NO", name, "NO", "county" if code else "country", year, minutes, times, "no-long-all", "nve", planned + unplanned))
    companies.check()
    for year, name, times, minutes, *_ in companies.rows():
        if name:
            out.append(row(company(name), name, "NO", "grid company", year, minutes, times, "no-long-all-company", "nve"))
    return out


def swedish(records):
    out = []
    for r in records:
        r = {k.lstrip("\ufeff"): v for k, v in r.items()}
        if not r["municipality"].strip():      # customers the source could not place in a municipality
            continue
        out.append(row("SE-" + r["municipality_id"].zfill(4), r["municipality"].strip(), "SE", "municipality", r["year"],
                       number(r["saidi_unpl_gt3min_all"], 1), number(r["saifi_unpl_gt3min_all"], 2), "se-long-unplanned", "ei"))
    return out


def slug(name):
    return re.sub("[^a-z0-9]+", "-", unicodedata.normalize("NFKD", name.lower()).encode("ascii", "ignore").decode()).strip("-")


def finnish(year, table):
    """The columns are found by the number of the key figure, since their place changes from year to year."""
    def column(mark):
        found = [i for line in table[:3] for i, cell in enumerate(line) if cell and mark in str(cell)]
        if len(found) != 1:
            raise ValueError(f"Finland {year}: {mark} found {len(found)} times")
        return found[0]
    hours, times = column("(3.7)"), column("(3.8)")
    out = []
    for line in table[1:]:
        if not line[0] or not str(line[0]).strip():
            continue
        name, h = str(line[0]).strip(), number(line[hours], 6)
        out.append(row("FI-" + slug(name), name, "FI", "grid company", year, None if h is None else round(h * 60, 1), number(line[times], 2), "fi-mv-unplanned", "energiavirasto"))
    return out


def danish():
    return [row("DK", "Denmark", "DK", "country", 2023, 30, None, "dk-all-grids", "energinet-2024"),
            row("DK", "Denmark", "DK", "country", 2024, 27, None, "dk-all-grids", "energinet-2025")]


def ceer_table(words):
    """One page of a CEER table. words = [(y, x, text)]; every number goes to the year above it, so blanks stay blank."""
    lines, last = [], None
    for y, x, text in sorted(words, key=lambda w: -w[0]):
        if last is None or last - y > 5:      # rows are 16 apart; a code and its numbers can sit a few points apart
            lines.append([])
            last = y
        lines[-1].append((x, text))
    head = next(v for v in lines if any(t == "Country" for _, t in v))
    years = {int(t): x for x, t in head if re.fullmatch(r"20\d\d", t)}
    out = {}
    for line in lines:
        line.sort()
        code = line[0][1].rstrip("*")
        if code not in CEER_NAMES:
            continue
        for x, text in line[1:]:
            if x < min(years.values()) - 25:      # the number of a footnote, beside the code
                continue
            if re.fullmatch(r"[\d,]+(\.\d+)?", text):
                year = min(years, key=lambda y: abs(years[y] - x))
                if abs(years[year] - x) > 25 or (code, year) in out:
                    raise ValueError(f"CEER: cannot place {code} {text}")
                out[code, year] = float(text.replace(",", ""))
    return out


def ceer(tables):
    """tables: title -> {(code, year): value}. The report's own footnotes go into the name of the area."""
    out = []
    for definition, tail in (("ceer-unplanned-all", "with ee"), ("ceer-unplanned-normal", "without ee")):
        minutes, times = tables["SAIDI unplanned " + tail], tables["SAIFI unplanned " + tail]
        for code, year in sorted(minutes.keys() | times.keys()):
            iso = ISO.get(code, code)
            note = {"EL": " (transmission grid only)", "FR": " (low voltage only)" if tail == "without ee" else "", "BE": " (minutes: Flanders only, times: Brussels and Wallonia only)"}.get(code, "")
            out.append(row(iso, CEER_NAMES[code] + note, iso, "country", year, minutes.get((code, year)), times.get((code, year)), definition, "ceer"))
    return out


def american(year, table):
    """State averages from the utility rows, each utility weighted by its customers, as EIA does in its own Table 11.3.
    Not taken from the workbook's sheet "State Totals": for 2025 that sheet leaves out utilities that are in the rows."""
    at = next(i for i, line in enumerate(table[:4]) if "Utility Number" in line)
    head = [str(c or "") for c in table[at]]
    minutes, times, customers = ([i for i, c in enumerate(head) if c.startswith(mark)] for mark in ("SAIDI", "SAIFI", "Number of Customers"))
    if (len(minutes), len(times), len(customers)) != (5, 5, 2) or head[3] != "State":
        raise ValueError(f"EIA {year}: unexpected columns")
    out = []
    for state, name in STATES.items():
        lines = [r for r in table[at + 1:] if r[3] == state]
        for definition, ieee, other in (("us-all", 0, 3), ("us-normal", 1, 4)):
            def mean(columns, digits):
                pairs = [(number(r[columns[k]], 6), number(r[customers[n]], 0)) for r in lines for k, n in ((ieee, 0), (other, 1))]
                pairs = [(v, w) for v, w in pairs if v is not None and w]
                return round(sum(v * w for v, w in pairs) / sum(w for _, w in pairs), digits) if pairs else None
            out.append(row("US-" + state, name, "US", "state", year, mean(minutes, 1), mean(times, 3), definition, "eia"))
    return out


def outlines():
    """Codes that have an outline: countries in geo-views-v1.json, smaller areas in data/world-map/outage-areas-*-v1.json."""
    views = json.loads((ROOT / "data/geo-views-v1.json").read_text(encoding="utf-8"))
    known = set(views["world"]["countries"]) | set(views["europe"]["countries"])
    for path in sorted((ROOT / "data/world-map").glob("outage-areas-*-v1.json")):
        known |= {f["properties"]["id"] for f in json.loads(path.read_text(encoding="utf-8"))["features"]}
    return known


def geo(r):
    """The outline code of a row. Norwegian county borders changed in 2020 and 2024, so their code names the border year."""
    if r["level"] == "county":
        return f"NO-{2019 if r['year'] < 2020 else 2020 if r['year'] < 2024 else 2024}-{r['id'][3:]}"
    if r["definition"] == "no-long-all-company" and r["year"] != companies.MAP_YEAR:      # the areas are known for one year only
        return None
    return r["id"]


def build(rows):
    known = outlines()
    for r in rows:
        r["geo"] = geo(r) if geo(r) in known else None
    rows = [r for r in rows if r["minutes"] is not None or r["times"] is not None]
    rows.sort(key=lambda r: (r["country"], r["level"], r["id"], r["definition"], r["year"]))
    return dict(schemaVersion=1, reviewed=REVIEWED, kind="reported yearly averages; US states calculated from reported figures",
                units=dict(minutes="minutes per customer in the year", times="cuts per customer in the year", energyNotSupplied="MWh in the year"),
                notice="Areas only. Rows with different definitions must not be compared. An average for an area says nothing about a single address, station or line.",
                definitions=DEFINITIONS, scales=SCALES, unknownColour=UNKNOWN, sources=SOURCES, areas=rows)


def validate(d):
    if d.get("schemaVersion") != 1 or not d["areas"]:
        raise ValueError("Outage history shape")
    sources, seen = {s["id"] for s in d["sources"]}, set()
    if any(not s[k] for s in d["sources"] for k in ("name", "url", "licence", "credit")):
        raise ValueError("Outage history source without name, address, licence or credit")
    for r in d["areas"]:
        key = r["id"], r["year"], r["definition"]
        if key in seen or r["source"] not in sources or r["definition"] not in d["definitions"] or not 1995 <= r["year"] <= 2026:
            raise ValueError(f"Outage history row {key}")
        seen.add(key)
        if r["minutes"] is None and r["times"] is None:
            raise ValueError(f"Outage history: empty row {key}")
        for field, top in (("minutes", 366 * 1440), ("times", 500), ("energyNotSupplied", 1e6)):
            v = r[field]
            if v is not None and (isinstance(v, bool) or not isinstance(v, (int, float)) or not 0 <= v <= top):
                raise ValueError(f"Outage history: {field} of {key}")
    return True


# ---------------------------------------------------------------- downloads
def fetch(cache, name, url):
    path = cache / name
    if not path.exists():
        request = urllib.request.Request(url, headers={"User-Agent": "curl/8.0", "Accept": "*/*"})
        with urllib.request.urlopen(request, timeout=90) as answer:
            data = answer.read()
        path.write_bytes(data)
        time.sleep(1)
    return path


def sheet(source, which):
    import openpyxl
    book = openpyxl.load_workbook(source, read_only=True, data_only=True)
    return [list(r) for r in (book.worksheets[which] if isinstance(which, int) else book[which]).iter_rows(values_only=True)]


def collect(cache):
    import pypdf
    rows, records, offset = norwegian() + danish(), [], 0
    while True:
        page = json.loads(fetch(cache, f"se_{offset}.json", f"{EI}?_limit=500&_offset={offset}").read_text(encoding="utf-8"))
        records += page["results"]
        offset += 500
        if offset >= page["resultCount"]:
            break
    if len(records) != page["resultCount"]:
        raise ValueError("Sweden: rows missing")
    rows += swedish(records)
    links = {}
    for href, text in re.findall(r'<a[^>]*href="([^"]*)"[^>]*>(.*?)</a>', fetch(cache, "fi.html", FI).read_text(encoding="utf-8"), re.S):
        text = re.sub("<[^>]+>", "", text).strip()
        year = re.search(r"tekniset tunnusluvut (20\d\d)", text)
        if year and text.startswith("Sähkö"):
            links[int(year[1])] = urllib.parse.quote(href.replace("&amp;", "&"), safe="/?=&%+()")
    if not links:
        raise ValueError("Finland: no files found on the page")
    for year, link in sorted(links.items()):
        rows += finnish(year, sheet(fetch(cache, f"fi{year}.xlsx", "https://energiavirasto.fi" + link), 0))
    tables = {}
    for page in pypdf.PdfReader(fetch(cache, "ceer71.pdf", CEER)).pages[100:106]:
        words = []
        page.extract_text(visitor_text=lambda t, cm, tm, f, s: words.append((round(tm[5] * cm[3] + cm[5]), round(tm[4] * cm[0] + cm[4]), t.strip())) if t.strip() else None)
        title = re.search(r"Table \d+ . Electricity (SAI[DF]I (?:unplanned with(?:out)? ee|planned))", " ".join(t for _, _, t in sorted(words, key=lambda w: (-w[0], w[1]))))
        tables[title[1]] = ceer_table(words)
    rows += ceer(tables)
    for year in range(2019, 2026):
        archive = fetch(cache, f"f861{year}.zip", EIA + ("zip/" if year == 2025 else "archive/zip/") + f"f861{year}.zip")
        with zipfile.ZipFile(archive) as z:
            name = next(n for n in z.namelist() if n.endswith(f"Reliability_{year}.xlsx"))
            rows += american(year, sheet(io.BytesIO(z.read(name)), "Reliability_States"))
    return build(rows)


# ---------------------------------------------------------------- findings
def ranks(values):
    order = sorted(range(len(values)), key=values.__getitem__)
    out, i = [0.] * len(values), 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and values[order[j + 1]] == values[order[i]]:
            j += 1
        for k in order[i:j + 1]:
            out[k] = (i + j) / 2
        i = j + 1
    return out


def rank_match(a, b):
    """1 = the same order, 0 = no connection (Spearman)."""
    return statistics.correlation(ranks(a), ranks(b))


def findings(d):
    def series(definition, level, field):
        out = {}
        for r in d["areas"]:
            if r["definition"] == definition and r["level"] == level and r[field] is not None:
                out.setdefault((r["id"], r["name"]), {})[r["year"]] = r[field]
        return out
    for definition, level in (("no-long-all", "county"), ("no-long-all-company", "grid company"), ("se-long-unplanned", "municipality"), ("fi-mv-unplanned", "grid company"), ("us-all", "state"),
                              ("us-normal", "state"), ("ceer-unplanned-all", "country"), ("ceer-unplanned-normal", "country")):
        for field in ("minutes", "times"):
            s = series(definition, level, field)
            years = sorted({y for v in s.values() for y in v})
            full = {k: v for k, v in s.items() if len(v) == len(years)}
            typical = {k: statistics.median(v.values()) for k, v in full.items()}
            order = sorted(typical, key=typical.get)
            print(f"\n{definition} {field}: {len(s)} areas, {years[0]}-{years[-1]}, {len(full)} with every year")
            print("  highest typical year:", ", ".join(f"{k[1]} {typical[k]:.4g}" for k in order[:-9:-1]))
            print("  lowest typical year:", ", ".join(f"{k[1]} {typical[k]:.4g}" for k in order[:4]))
            if len(years) > 3 and len(full) > 9:
                half, quarter = len(years) // 2, max(1, len(full) // 4)
                a, b = ([statistics.median(v[y] for y in part) for v in full.values()] for part in (years[:half], years[-half:]))
                top = lambda x: set(sorted(range(len(x)), key=x.__getitem__)[-quarter:])
                near = [rank_match([v[y] for v in full.values()], [v[z] for v in full.values()]) for y, z in zip(years, years[1:])]
                print(f"  first {half} years against last {half}: rank match {rank_match(a, b):.2f}; of the worst quarter {len(top(a) & top(b))} of {quarter} stayed there")
                print(f"  one year against the next: rank match {min(near):.2f} to {max(near):.2f}")


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("--cache", type=Path)
    args.add_argument("--findings", action="store_true")
    a = args.parse_args()
    if a.cache:
        a.cache.mkdir(parents=True, exist_ok=True)
        result = collect(a.cache)
        validate(result)
        head = json.dumps({k: v for k, v in result.items() if k != "areas"}, ensure_ascii=False, indent=1)
        lines = ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in result["areas"])
        OUT.write_text(head[:-2] + ',\n "areas": [\n' + lines + "\n]}\n", encoding="utf-8", newline="\n")
        print("rows", len(result["areas"]), "bytes", OUT.stat().st_size)
    if a.findings:
        sys.stdout.reconfigure(encoding="utf-8")
        findings(json.loads(OUT.read_text(encoding="utf-8")))
