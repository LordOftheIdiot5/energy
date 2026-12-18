"""Offline French government fuel ZIP normalization; no network or database writes."""
import io
import zipfile
import hashlib
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from decimal import Decimal
from zoneinfo import ZoneInfo

SOURCE = "https://www.prix-carburants.gouv.fr/rubrique/opendata/"
FUELS = {"1":"diesel","2":"petrol95","3":"e85","4":"lpg","5":"e10","6":"petrol98"}
NAMES = {"1":"Gazole","2":"SP95","3":"E85","4":"GPLc","5":"E10","6":"SP98"}

def normalize(blob, *, price_scale, retrieved_at):
    if price_scale not in (1,1000):
        raise ValueError("Explicit source price scale required")
    if len(blob)>64*1024*1024 or retrieved_at.tzinfo is None:
        raise ValueError("Invalid input")
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        members=[x for x in z.infolist() if not x.is_dir()]
        if len(members)!=1 or not members[0].filename.lower().endswith(".xml") or members[0].file_size>512*1024*1024:
            raise ValueError("Unexpected archive")
        raw=z.read(members[0])
    if b"<!DOCTYPE" in raw.upper() or b"<!ENTITY" in raw.upper():
        raise ValueError("XML declarations forbidden")
    root=ET.fromstring(raw)
    if root.tag!="pdv_liste":
        raise ValueError("Unexpected XML root")
    stations=[]; observations={}; seen=set()
    for s in root.findall("pdv"):
        sid=s.attrib["id"]
        if not sid.isdigit() or sid in seen:
            raise ValueError("Invalid station identity")
        seen.add(sid)
        lat=float(s.get("latitude"))/100000 if s.get("latitude") else None
        lon=float(s.get("longitude"))/100000 if s.get("longitude") else None
        if (lat is not None and not -90<=lat<=90) or (lon is not None and not -180<=lon<=180):
            raise ValueError("Invalid coordinates")
        key="FR:"+sid
        stations.append(dict(station_id=key,country="FR",latitude=lat,longitude=lon,address=s.findtext("adresse"),city=s.findtext("ville"),postal_code=s.get("cp")))
        for p in s.findall("prix"):
            fid=p.attrib["id"]
            if fid not in FUELS or p.get("nom")!=NAMES[fid]:
                raise ValueError("Unknown fuel grade")
            value=Decimal(p.attrib["valeur"])/price_scale
            if not value.is_finite() or not Decimal("0.1")<=value<=Decimal("5"):
                raise ValueError("Invalid price or scale")
            local=datetime.fromisoformat(p.attrib["maj"])
            if local.tzinfo is not None:
                raise ValueError("Expected French local timestamp")
            zone=ZoneInfo("Europe/Paris")
            candidates={local.replace(tzinfo=zone,fold=f).astimezone(timezone.utc) for f in (0,1)}
            valid={t for t in candidates if t.astimezone(zone).replace(tzinfo=None)==local}
            if len(valid)!=1:
                raise ValueError("Ambiguous or nonexistent local timestamp")
            stamp=valid.pop()
            if stamp>retrieved_at:
                raise ValueError("Future observation")
            ident=(key,FUELS[fid],stamp.isoformat())
            row=dict(station_id=key,fuel=FUELS[fid],reported_at=stamp.isoformat(),price_eur_litre=float(value),currency="EUR",observation_type="official_reported")
            if ident in observations and observations[ident]!=row:
                raise ValueError("Conflicting observation")
            observations[ident]=row
    if not stations or not observations:
        raise ValueError("Empty dataset")
    return dict(source=SOURCE,license="Licence Ouverte / Open Licence",source_sha256=hashlib.sha256(blob).hexdigest(),retrieved_at=retrieved_at.isoformat(),stations=stations,observations=list(observations.values()))
