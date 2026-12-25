"""Which owners may be published. Private people are not named: not in a public file, not on a page.

Norway (NVE): an owner is kept when it is clearly a company, a public body or a group of landowners. Everything else says
"Private owner, not shown", also a few companies whose name does not show what they are.
WRI archive (world, 2021): most owners are companies written without a form, so only an owner that is written like a person goes: with a
title (Mr, Mrs ...), or a given name or initials before a family name, and no word that shows a company, council, farm or group. Email
addresses go too. A few companies named after a person go with them: better one company too many than one person named.
Every collector that writes one of FILES calls clean() before it writes, and on the file it finds. The site build does it once more."""
import json
import re
from pathlib import Path

from given_names import FAMILY, GIVEN

HIDDEN = "Private owner, not shown"
NOTE = "Private owner, not shown: an owner is only given when it is clearly a company, a public body or a group of landowners."
COMPANY = re.compile(r"(^|[\s(])(AS|A/S|A/L|AL|ASA|SA|SF|KF|HF|IKS|DA|ANS|KS|BA|AB|GMBH|NUF|FKF|LTD|FYLKESKOMMUNE|KOMMUNE)([\s).]|$)|^(STATKRAFT|DIREKTORATET|NORGES VASSDRAGS|STATSKOG)", re.I)
# words that only a group, a works or a public body has in its name; NVE cuts names at 30 letters, so the end may be missing
GROUP = re.compile(r"(kraftlag|fallrettslag|fallrettighetslag|falleigarlag|fallrettseiagarlag|grunneierlag|grunneigarlag|vatningslag|elvalag|elvelag|historielag|andelslag)(et)?([\s,.]|$)|kraftsels[kc][ka][pb]|^aktiesels[kc][ka][pb]|aktieselskab$|turistforening|bru[kg]seierf|oppgavefellesskap|museum([\s,.]|$)|videreg[åa]ende skole|elektrisitetsv|(vass|vann|energi|\bel)verk([\s,.]|$)|(grunneiere|grunneierne|grunneigarane|fallrettseiere|fallrettseierne)(\s+(i|for|på|ved|langs|til)\s|\s*$)", re.I)
PERSON_AFTER = re.compile(r"\s*,?\s*(?:(?<!\w)v/|c/o\s|(?<!\w)att[.:]).*$", re.I)      # "X kraftlag v/ a person": the group stays, the person goes
TITLE = re.compile(r"(^|[\s,;(/&-])(mr|mrs|ms|miss|messrs|dr|sir|lord|lady)\.?[\s,]", re.I)
MISTER = re.compile(r"(^|[\s,;(/&-])(mr|mrs|miss|messrs)\.?[\s,]", re.I)      # always a person; "MS Solar LLC" and "Dr X Mills Limited" are firms
FIRM = re.compile(r"(^|[\s,.(])(ltd|limited|plc|llp|llc|inc|council|company|co)\.?\)?$", re.I)

# a word that shows a company, a public body, a farm business or a group
FIRM_WORD = re.compile(r"(?<!\w)(ltda?|limited|plc|llp|llc|l\.?p|inc|incorporated|corp\w*|co|cos|company|companies|council|group\w*|holdings?|partners\w*|joint|venture|\w*energ\w*|\w*power|solar\w*|wind\w*|hydro\w*|hidro\w*|renewable\w*|electri\w*|farms?|farming|"
                       r"estates?|trust|univ\w*|college|school|academy|water|bio\w*|gas|oil|petroleum|services?|systems?|develop\w*|generation|environment\w*|recycling|invest\w*|capital|manage\w*|authority|board|ports?|city|town|village|county|district|association|"
                       r"society|co-?op\w*|foundation|church|club|industr\w*|engineering|foods?|paper|steel|cement|sugar|mills?|mining|mines?|resources|solutions|technolog\w*|international|s\.?a\.?|s\.?l\.?|ag|gmbh|kg|mbh|ohg|gbr|spa|s\.?p\.?a\.?|srl|s\.?r\.?l\.?|s\.?r\.?o\.?|"
                       r"a\.?s\.?|oyj?|ky|ab|aps|bv|b\.v\.|nv|sp\.?|z\.?o\.?o\.?|pty|bhd|pt|tbk|park|cent(er|re)|airport|hospital|medical|clinic|propert\w*|homes|housing|products?|works|planning|commission\w*|utilit\w*|ministry|state|municipal\w*|project\w*|station|plant|"
                       r"mall|hotel|casino|resort|bank|insurance|consult\w*|construction|contract\w*|associates|enterprises?|trading|brewer\w*|dairy|landfill|waste|heat\w*|supply|network|nurser\w*|quarr\w*|photovoltai\w*|pv|memorial|laborator\w*|manufactur\w*|refin\w*|irrigation|dam|reservoir|cie|army|navy|bureau|agency|department|mcr|distill\w*|e\.e\.)(?!\w)", re.I)
INITIALS = re.compile(r"([A-Z]\.?){1,2}$")

# Companies with a person's name, matched on the whole name only. Each is checked at Companies House and as owner of such a plant:
# John Laing Limited 01345670 (Dungavel and Llynfi wind farms, sold by John Laing Group plc), Bernard Matthews Wind Farm (Weston) LLP OC384941.
KNOWN_COMPANIES = frozenset(("John Laing", "Bernard Matthews"))


def like_a_person(name):
    """A given name or initials, then a family name, and nothing that shows a company, council, farm business or group."""
    if " ".join(name.split()) in KNOWN_COMPANIES:
        return False
    words = re.sub(r"\s+(and|&)\s+(sons?|bros\.?|brothers|daughters?|partners?)\.?$", "", " ".join(re.sub(r"^\s*(ing|dipl\.-ing|herr|frau)\.?\s", "", name, flags=re.I).split()), flags=re.I)
    if FIRM_WORD.search(words):
        return False
    words = words.replace(",", " ").split()
    if len(words) > 2 and words[-1].strip(".").lower() in ("jr", "sr", "ii", "iii", "junior", "senior"):
        words.pop()
    if not 2 <= len(words) <= 7:
        return False
    first, last, small = words[0], words[-1], ("and", "&", "y", "e", "und", "de", "del", "la", "van", "von", "der", "den", "da", "di", "le", "mc", "mac", "o", "st", "of")
    if not re.fullmatch(r"[^\W\d_][\w'’.-]*", last) or not all(w.lower() in small or re.fullmatch(r"[^\W\d_a-zà-ÿ][\w'’.-]*", w) for w in words):
        return False
    family = last.lower() in FAMILY
    if first.lower().strip(".") in GIVEN or first.lower().split("-")[0] in GIVEN and "-" in first:
        return True
    if len(last) > 2 and (re.fullmatch(r"[A-Z]\.?", first) or INITIALS.match(first) and "." in first):      # A Smith, A.B. Smith, A B Smith, A & B Smith
        return not last.isupper() or family or len(words) == 2 and "." in first
    if last.lower().strip(".") in GIVEN and "," in name:      # Smith, John
        return True
    return family and first.isupper() and len(first) <= 3 and all(w.lower() in small or w.isupper() and len(w) <= 3 for w in words[:-1])      # RM Brown, HB and CH Barker


def without_people(name):
    """"Firm (a person)" and "a person / Firm" keep the firm. Nothing left: the owner is private."""
    if like_a_person(name):
        return HIDDEN
    parts = [p.strip() for p in re.split(r"[/()]", name)]
    if any(len(p) == 1 for p in parts):      # "F/V Name" is one name
        return name
    for p in filter(like_a_person, parts):
        part = re.escape(p)
        name = re.sub(rf"\s*\(\s*{part}\s*\)|\s*/\s*{part}(?=\s*([/)]|$))|{part}\s*/\s*", "", name)
    return HIDDEN if like_a_person(name) else name


def norwegian(name):
    name = " ".join(name.split()) if isinstance(name, str) else ""
    if not name or name == HIDDEN:
        return name or None
    short = PERSON_AFTER.sub("", name)
    return short if short and "@" not in short and (COMPANY.search(short) or GROUP.search(short)) else HIDDEN


def archive(name):
    if not isinstance(name, str) or not name:
        return name
    if "@" in name:
        name = re.split(r"\s+-\s|[(<,;]", name)[0].strip()      # what stands before the contact person
        return name if FIRM.search(name) else HIDDEN
    return HIDDEN if MISTER.search(name) or TITLE.search(name) and not FIRM.search(name) else without_people(name)


# file: (the field, the rule, the field that goes with it)
FILES = {
    "nve-projects-v1.json": ("vannkraftverkEier", norwegian, None),
    "nve-stations-v1.json": ("vannkraftverkEier", norwegian, None),
    "hydro-plants-v1.json": ("owner", norwegian, "owner_orgnr"),
    "hydro-owners-v1.json": ("name", norwegian, "orgnr"),
    "europe-plants-v1.json": ("owner", archive, None),
    "global-plants-wri-v130.json": ("owner", archive, None),
}


def clean(name, data):
    """The same data without private owners. Twice gives the same answer. Rows, sizes and places stay."""
    field, rule, number = FILES[name]
    for r in data["rows"]:
        if r.pop("ownerNotShown", None):      # how the first version of this rule marked a private owner
            r[field] = HIDDEN
        if r.get(field) is None or r.get(field) == "":
            continue
        r[field] = rule(r[field])
        if r[field] == HIDDEN and number:
            r[number] = None
    if name == "hydro-owners-v1.json":      # a list of owners: a private one has no line
        data["rows"] = [r for r in data["rows"] if r[field] != HIDDEN]
    else:
        data["owners_not_shown"] = sum(r.get(field) == HIDDEN for r in data["rows"])
        data["owners_note"] = NOTE if rule is norwegian else "Private owner, not shown: owners written like a person, and email addresses, are left out by Nordl."
    return data


def clean_file(path):
    """Cleans a file that is already there. Returns True when something changed."""
    from hydro_extended import write_json
    path = Path(path)
    if not path.exists():
        return False
    data = json.loads(path.read_text(encoding="utf-8"))
    before = json.dumps(data)
    if json.dumps(clean(path.name, data)) == before:
        return False
    write_json(path, data)
    return True


def left(name, data):
    """How many owners in the data are still not allowed. A count, never a name."""
    field, rule, number = FILES[name]
    return sum(1 for r in data["rows"] if r.get(field) and (rule(r[field]) != r[field] or (r[field] == HIDDEN and number and r.get(number))))


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1] / "data"
    for name in FILES:
        print(name, "cleaned" if clean_file(root / name) else "already clean", json.loads((root / name).read_text(encoding="utf-8")).get("owners_not_shown", ""))
