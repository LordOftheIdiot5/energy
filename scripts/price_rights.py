"""Price response rights gate. Only documented open Energy-Charts zones, plus a
separate explicit Energi Data Service (Energinet) allowlist for zones Energy-Charts
does not openly cover. Do not preserve restricted or unverified fallback data as
open. Other feeds retain their own terms and are excluded from the commercial
export allowlist.
"""
from urllib.parse import urlsplit
OPEN_ZONES=frozenset("AT BE CH CZ DE-LU DE-AT-LU DK1 DK2 FR HU IT-North NL NO2 PL SE4 SI".split())
# Energi Data Service DayAheadPrices: free reuse incl. commercial, credit "Source: Energinet"
# (https://www.energidataservice.dk/terms-and-conditions). The only source for SE3; for the other
# zones the backup when Energy-Charts has no price (its dataset covers these six areas).
EDS_AREAS={"SE3":"SE3","SE4":"SE4","NO2":"NO2","DK1":"DK1","DK2":"DK2","DE-LU":"DE"}
EDS_ZONES=frozenset(EDS_AREAS)
EDS_HOST="api.energidataservice.dk"
EDS_PATH="/dataset/DayAheadPrices"
EDS_TERMS="https://www.energidataservice.dk/terms-and-conditions"
EDS_LICENSE="Source: Energinet. Energi Data Service terms: free reuse including commercial use with credit ("+EDS_TERMS+")"
EDS_SOURCE="Energi Data Service / Energinet (DayAheadPrices)"
# Energy-Charts zones whose day-ahead prices are not CC BY 4.0 (Energy-Charts' response says "private and internal
# use only" and refers licensing to the original providers such as EPEX SPOT). Shown with attribution on the owner's
# decision ("yes do that", 21 Dec 2026, under the 19 Dec 2026 data-use rule). Display only: these rows carry
# RIGHTS_BASIS, keep the upstream licence text, and stay out of the open price history and archive (permitted()).
ATTRIBUTED_ZONES=frozenset({"FI","ES"})
ATTRIBUTED_SOURCE="Energy-Charts.info (Fraunhofer ISE)"
RIGHTS_BASIS=("Source: Energy-Charts.info (Fraunhofer ISE). Shown with attribution under the Nordl owner's data-use "
              "decision of 19 Dec 2026; the upstream terms for this zone (licenseInfo) are not an open licence.")
# ENTSO-E day-ahead prices (12.1.D), collected by Stockwatch. Outside ENTSO-E's free re-use list, so never "open":
# shown with credit under the owner's decision of 19 Dec 2026 (all collected data may be used with credit, also where a
# provider's terms say otherwise). On 25 Dec 2026, with Energy-Charts down, the owner decided for the archive: keep
# Energy-Charts and add the backups. So the archive keeps these rows for ENTSOE_ARCHIVE when Energy-Charts has no price.
# Each row carries its source, this licence text and the basis, so one source can be taken out again. They stay out of
# the open price history.
ENTSOE_ZONES=frozenset("""AL AT BE BG CH CZ DE-LU DK1 DK2 EE ES FI FR GR HR HU IE-SEM IT-North IT-Centre-North IT-Centre-South
 IT-South IT-Calabria IT-Sicily IT-Sardinia LT LV ME MK NL NO2 PL PT RO RS SE3 SE4 SI SK XK CY""".split())
ENTSOE_URL="https://stocks.nordl.dev/data/entsoe-prices-v1.json"
ENTSOE_SOURCE="ENTSO-E Transparency Platform"
ENTSOE_LICENSE="ENTSO-E 12.1.D day-ahead prices: outside ENTSO-E's free re-use list"
ENTSOE_BASIS=("Source: ENTSO-E Transparency Platform. Shown with attribution under the Nordl owner's data-use "
              "decision of 19 Dec 2026; not an open licence.")
ENTSOE_ARCHIVE=frozenset("AT BE CH DE-LU DK1 DK2 FI FR IT-North NL NO2 PL SE3 SE4".split())
# Hva koster strommen and Elpriset just nu: "freely available to anyone, for anything", credit welcome (their API pages,
# read 25 Dec 2026). In the archive under the same decision of 25 Dec 2026.
NORDIC={**{z:("Hva koster str\u00f8mmen","www.hvakosterstrommen.no") for z in ("NO1","NO3","NO4","NO5")},**{z:("Elpriset just nu","www.elprisetjustnu.se") for z in ("SE1","SE2")}}
NORDIC_LICENSE="Freely available for any use, credit welcome (https://www.hvakosterstrommen.no/strompris-api, https://www.elprisetjustnu.se/elpris-api)"
def nordic_source(zone):
    return NORDIC[zone][0]
def archived_price(row):
    """Which day-ahead prices the archive may hold, judged on the row's own zone, licence and source."""
    zone,terms,source=row.get("zone"),row.get("license"),str(row.get("source") or "");p=urlsplit(source)
    if p.scheme!="https":return False
    if p.netloc=="api.energy-charts.info":return permitted(zone,terms)
    if zone in NORDIC:return terms==NORDIC_LICENSE and p.netloc==NORDIC[zone][1] and p.path.startswith("/api/v1/prices/")
    return eds_permitted(zone,terms,source) or (zone in ENTSOE_ARCHIVE and terms==ENTSOE_LICENSE and entsoe_permitted(zone,row.get("rights_basis"),source))
def attributed(zone,rights_basis):
    """Restricted Energy-Charts zone, explicitly marked for attributed display."""
    return zone in ATTRIBUTED_ZONES and zone not in OPEN_ZONES and rights_basis==RIGHTS_BASIS
def permitted(zone,license_info):
    s=str(license_info or "").lower()
    return zone in OPEN_ZONES and ("cc by 4.0" in s or "creativecommons.org/licenses/by/4.0" in s) and not any(term in s for term in ("private and internal","private use","non-commercial","prohibited","not permitted"))
def eds_permitted(zone,license_info,source_url):
    """Explicit EDS allowlist: zone, exact licence text, https host and dataset path."""
    if zone not in EDS_ZONES or license_info!=EDS_LICENSE or not isinstance(source_url,str):return False
    p=urlsplit(source_url)
    return p.scheme=="https" and p.netloc==EDS_HOST and p.path==EDS_PATH
def eur_mwh(unit):
    return str(unit or "").replace(" ","").replace("€","EUR").lower()=="eur/mwh"
def entsoe_permitted(zone,rights_basis,source_url):
    return zone in ENTSOE_ZONES and rights_basis==ENTSOE_BASIS and source_url==ENTSOE_URL
def displayable(zone,day):
    """May this zone's price day be shown? Judged on the source the day really came from."""
    if not isinstance(day,dict):return False
    url=day.get("sourceUrl")
    if not isinstance(url,str):return False
    p=urlsplit(url)
    if p.scheme=="https" and p.netloc=="api.energy-charts.info":
        return permitted(zone,day.get("licenseInfo")) or attributed(zone,day.get("rightsBasis"))
    return eds_permitted(zone,day.get("licenseInfo"),url) or entsoe_permitted(zone,day.get("rightsBasis"),url)
