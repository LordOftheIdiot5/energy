"""Which owners may be published. Private people are not named: not in a public file, not on a page.

Norway (NVE): an owner is kept when it is clearly a company, a public body or a group of landowners. Everything else says
"Private owner, not shown", also a few companies whose name does not show what they are.
WRI archive (world, 2021): most owners are companies written without a form, so only the clear cases go: an owner written with a
title (Mr, Mrs ...) and every email address.
Every collector that writes one of FILES calls clean() before it writes, and on the file it finds. The site build does it once more."""
import json
import re
from pathlib import Path

HIDDEN = "Private owner, not shown"
NOTE = "Private owner, not shown: an owner is only given when it is clearly a company, a public body or a group of landowners."
COMPANY = re.compile(r"(^|[\s(])(AS|A/S|A/L|AL|ASA|SA|SF|KF|HF|IKS|DA|ANS|KS|BA|AB|GMBH|NUF|FKF|LTD|FYLKESKOMMUNE|KOMMUNE)([\s).]|$)|^(STATKRAFT|DIREKTORATET|NORGES VASSDRAGS|STATSKOG)", re.I)
# words that only a group, a works or a public body has in its name; NVE cuts names at 30 letters, so the end may be missing
GROUP = re.compile(r"(kraftlag|fallrettslag|fallrettighetslag|falleigarlag|fallrettseiagarlag|grunneierlag|grunneigarlag|vatningslag|elvalag|elvelag|historielag|andelslag)(et)?([\s,.]|$)|kraftsels[kc][ka][pb]|^aktiesels[kc][ka][pb]|aktieselskab$|turistforening|bru[kg]seierf|oppgavefellesskap|museum([\s,.]|$)|videreg[åa]ende skole|elektrisitetsv|(vass|vann|energi|\bel)verk([\s,.]|$)|(grunneiere|grunneierne|grunneigarane|fallrettseiere|fallrettseierne)(\s+(i|for|på|ved|langs|til)\s|\s*$)", re.I)
PERSON_AFTER = re.compile(r"\s*,?\s*(?:(?<!\w)v/|c/o\s|(?<!\w)att[.:]).*$", re.I)      # "X kraftlag v/ a person": the group stays, the person goes
TITLE = re.compile(r"(^|[\s,;(/&-])(mr|mrs|ms|miss|messrs|dr|sir|lord|lady)\.?[\s,]", re.I)
MISTER = re.compile(r"(^|[\s,;(/&-])(mr|mrs|miss|messrs)\.?[\s,]", re.I)      # always a person; "MS Solar LLC" and "Dr X Mills Limited" are firms
FIRM = re.compile(r"(^|[\s,.(])(ltd|limited|plc|llp|llc|inc|council|company|co)\.?\)?$", re.I)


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
    return HIDDEN if MISTER.search(name) or TITLE.search(name) and not FIRM.search(name) else name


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
        data["owners_note"] = NOTE if rule is norwegian else "Private owner, not shown: owners written with a title, and email addresses, are left out by Nordl."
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
