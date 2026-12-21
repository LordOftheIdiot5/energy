"""Price response rights gate. Only documented open Energy-Charts zones, plus a
separate explicit Energi Data Service (Energinet) allowlist for zones Energy-Charts
does not openly cover. Do not preserve restricted or unverified fallback data as
open. Other feeds retain their own terms and are excluded from the commercial
export allowlist.
"""
from urllib.parse import urlsplit
OPEN_ZONES=frozenset("AT BE CH CZ DE-LU DE-AT-LU DK1 DK2 FR HU IT-North NL NO2 PL SE4 SI".split())
# Energi Data Service DayAheadPrices: free reuse incl. commercial, credit "Source: Energinet"
# (https://www.energidataservice.dk/terms-and-conditions). Deliberately one zone: SE3 is not
# among the open Energy-Charts zones; zones already served by Energy-Charts stay on that source.
EDS_ZONES=frozenset({"SE3"})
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
