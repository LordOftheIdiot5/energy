"""Build an explicit public artifact, never the checkout. Fail closed."""
import argparse,hashlib,json,re,shutil
from pathlib import Path
from publication_policy import write_projection,project_snapshot,project_economic,project_shared,SHARED_ZONES
from price_rights import archived_price
from build_plant_pages import generate
ROOT=Path(__file__).resolve().parents[1]
<<<<<<< HEAD
SITE="index.html front-page.js front-page.css front-text.js energy-look.css energy-menu.js fonts/sora-latin.woff2 fonts/sora-latin-ext.woff2 fonts/SORA-LICENSE.txt fonts/inter-latin.woff2 fonts/inter-latin-ext.woff2 fonts/INTER-LICENSE.txt power-map.html generation-now.js power-map.js power-map.css map-lost.js map.html world-map.js world-map-data.js outages-now.js gas-use.js outages-large.js outage-history.js world-map-3d.js world-map-sim.js world-map-find.js world-map-real.js world-map-result.js world-map-where.js world-map-change.js world-map-models.webp world-map.css data-centres.js briefings.html briefings.js overview-insights.js overview-v2.js overview-world.js overview-v2.css prices-answer.js last-weeks.js last-weeks.css grid-answer.js weather-answer.js planned-answer.js hydro-answer.js prices-answer.css grid-answer.css weather-answer.css planned-answer.css hydro-answer.css ship-count.js intl-fuel.js economics-overview.js grid-supply.html energy-expansion-n54b.css energy-expansion-n54b.js us-grid.html us-grid.css us-grid.js solar-wind.html solar-wind.css solar-wind.js solar-wind-answer.js solar-wind-answer.css transformers.html transformers.css transformers.js near.html near.css near.js oil.html oil.css oil.js renewable-generation.js gb-renewable-mix.js ember-renewables.js eia-state-renewables.js norway-renewables.js guide.html CNAME robots.txt style.css workspace.css portal.css energy-map.css research-tools.css premium.css terminal.css geography.css visual-terminal.css overview-layout.css energy-pro.css asset-pages.css energy-contours.svg asset-research.js data-cache.js energy-atlas.js atlas-declutter.js atlas-world-fallback.js atlas-wind-vectors.js atlas-measured-flows.js atlas-gdw.js atlas-regional-grid.js atlas-projects.js atlas-manufacturing.js atlas-uk-projects.js atlas-us-generators.js atlas-nacei-oilgas.js atlas-gem-pipelines.js atlas-gpu.js global-atlas.js atlas-assets.js hydro-atlas.js energy-land.js energy-map.js energy-topo.js feed-freshness.js geo-labels.js geography.js hydro-intelligence.js infrastructure.js map-navigation.js market-reference.js company-economics.js nordl-charts.js chart-lab.js ssb-energy.js energinet-energy.js plant-profile.js plant-tile-map.js portal.js project-atlas.js public-grid-map.js regional-atlas.js page-map-base.js release-research.js research-tools.js satellite-layer.js shared-energy.js terminal.js terrain-relief.js visual-terminal.js weather-geography.js workspace.js nordic-observations.js energy-data-access.js daily-monitor.js brand/energy-mark.svg brand/energy-wordmark-dark.svg brand/energy-wordmark-light.svg brand/energy-social.svg brand/energy-social.png brand/energy-brand.css brand/nordl-foundation-v1.css kit/nordl-kit.css kit/nordl-cards.js kit/sources.json company-answer.js company-answer.css page-parts.js page-parts.css map-frame.js map-frame.css living-map.js power-flows.html power-flows.js power-prices.html power-prices.js power-prices.css calculators.html calculators.js calculators.css power-plants.html power-plants.js wind-solar.html wind-solar.js weather.html weather.js hydro.html hydro.js hydro.css countries.html countries.js internet.html internet.js energy-map.html map-places.js gb-index.js gas.html gas.js fuel-prices.html fuel-prices.js company-economics.html company-page.js data.html data-page.js data-centres.html data-centres-page.js grid-supply-chains.html grid-supply-chains.js manufacturing.html manufacturing.js".split()
=======
SITE="index.html research-assistant.html research-assistant.js demand-scenarios.html demand-scenarios.js history.html history.js research-pages.css front-page.js front-page.css front-text.js energy-look.css energy-menu.js fonts/sora-latin.woff2 fonts/sora-latin-ext.woff2 fonts/SORA-LICENSE.txt fonts/inter-latin.woff2 fonts/inter-latin-ext.woff2 fonts/INTER-LICENSE.txt power-map.html generation-now.js power-map.js power-map.css map-lost.js map.html world-map.js world-map-data.js outages-now.js gas-use.js outages-large.js outage-history.js world-map-3d.js world-map-sim.js world-map-find.js world-map-real.js world-map-result.js world-map-where.js world-map-change.js world-map-models.webp world-map.css data-centres.js briefings.html briefings.js overview-insights.js overview-v2.js overview-world.js overview-v2.css prices-answer.js last-weeks.js last-weeks.css grid-answer.js weather-answer.js planned-answer.js hydro-answer.js prices-answer.css grid-answer.css weather-answer.css planned-answer.css hydro-answer.css ship-count.js intl-fuel.js economics-overview.js grid-supply.html energy-expansion-n54b.css energy-expansion-n54b.js us-grid.html us-grid.css us-grid.js solar-wind.html solar-wind.css solar-wind.js solar-wind-answer.js solar-wind-answer.css transformers.html transformers.css transformers.js near.html near.css near.js oil.html oil.css oil.js renewable-generation.js gb-renewable-mix.js ember-renewables.js eia-state-renewables.js norway-renewables.js guide.html CNAME robots.txt style.css workspace.css portal.css energy-map.css research-tools.css premium.css terminal.css geography.css visual-terminal.css overview-layout.css energy-pro.css asset-pages.css energy-contours.svg asset-research.js data-cache.js energy-atlas.js atlas-declutter.js atlas-world-fallback.js atlas-wind-vectors.js atlas-measured-flows.js atlas-gdw.js atlas-regional-grid.js atlas-projects.js atlas-manufacturing.js atlas-uk-projects.js atlas-us-generators.js atlas-nacei-oilgas.js atlas-gem-pipelines.js atlas-gpu.js global-atlas.js atlas-assets.js hydro-atlas.js energy-land.js energy-map.js energy-topo.js feed-freshness.js geo-labels.js geography.js hydro-intelligence.js infrastructure.js map-navigation.js market-reference.js company-economics.js nordl-charts.js chart-lab.js ssb-energy.js energinet-energy.js plant-profile.js plant-tile-map.js portal.js project-atlas.js public-grid-map.js regional-atlas.js page-map-base.js release-research.js research-tools.js satellite-layer.js shared-energy.js terminal.js terrain-relief.js visual-terminal.js weather-geography.js workspace.js nordic-observations.js energy-data-access.js daily-monitor.js brand/energy-mark.svg brand/energy-wordmark-dark.svg brand/energy-wordmark-light.svg brand/energy-social.svg brand/energy-social.png brand/energy-brand.css brand/nordl-foundation-v1.css kit/nordl-kit.css kit/nordl-cards.js kit/sources.json company-answer.js company-answer.css page-parts.js page-parts.css map-frame.js map-frame.css living-map.js power-flows.html power-flows.js power-prices.html power-prices.js power-prices.css calculators.html calculators.js calculators.css power-plants.html power-plants.js internet.html internet.js energy-map.html map-places.js gb-index.js".split()
>>>>>>> origin/feat/history-scenarios-assistant
DATA="planned-near-v1.json norway-places-v1.json outage-history-v1.json gas-use-check-v1.json gas-use-yearly-v1.json gas-use-monthly-v1.json transformers-v1.json geo-views-v1.json region-power-v1.json intl-fuel-v1.json atlas-world-borders-v512.json atlas-world-land-v512.json catalog-v1.json commercial-catalog-v1.json hydro-v1.json hydro-normal-v1.json hydro-plants-v1.json hydro-owners-v1.json hydro-validation-v1.json norway-zones-v1.json nve-catchments-v1.json nve-projects-v1.json uk-repd-projects-v1.json nacei-oilgas-2017-v1.json nve-reservoirs-v1.json nve-stations-v1.json europe-plants-v1.json europe-large-plants-v1.json weather-geography-v1.json weather-vintages-v1.json owner-company-links-v1.json living-map-v1.json living-map-layers-v1.json living-map-world-v1.json living-map-shapes-v1.json internet/broadband-coverage-v1.json internet/sea-cables-v1.json internet/mast-density-v1.json internet/norway-coverage-v1.json".split()
DOCS="V89-API.md v85-benchmark-results.json v86-price-benchmark-results.json".split()
# Shared parts of the new pages, and the trade in grid equipment; left out where another page has already put them on the list
SITE+=[f for f in "living-map.js map-frame.js map-extras.js map-frame.css page-parts.js page-parts.css planned-projects.html planned-projects.js planned-projects.css outlook.html outlook.js".split() if f not in SITE]
DATA+=[f for f in "living-map-v1.json living-map-world-v1.json living-map-lines-v1.json data-centre-power-v1.json grid-equipment-trade-v1.json planned-gb-v1.json planned-us-v1.json planned-sea-v1.json".split() if f not in DATA]
KINDS={"day-ahead","entsoe-series","gas-storage","snow-water","weather-forecast"}
def load(p):return json.loads(p.read_text(encoding="utf-8"))
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def copy(root,out,name):
    a=root/name
    if not a.is_file() or a.is_symlink():raise ValueError("Missing or unsafe file: "+name)
    b=out/name;b.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(a,b)
def assert_public(root):
    for file,fn in (("energy.json",project_snapshot),("economic-reference-v1.json",project_economic),("entsoe-open.json",project_shared)):
        d=load(root/"data"/file)
        if d!=fn(d):raise ValueError("Unapproved source snapshot: "+file)
def validate_uk_repd(d):
    if d.get("schema_version") != 1 or d.get("release") != "2026-10" or d.get("published") != "2026-11-13" or d.get("license") != "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/" or d.get("source") != "https://www.gov.uk/government/publications/renewable-energy-planning-database-quarterly-extract" or d.get("source_sha256") != "48e76c49f33a1090e78108d1ea9bfe689b35963ea3be1bb4f6516d038a5ff862":
        raise ValueError("Unapproved UK REPD project provenance")
    counts = d.get("counts", {})
    rows = d.get("rows")
    if counts.get("source_records") != 14968 or counts.get("mapped_records") != 14388 or counts.get("duplicate_source_rows") != 1 or not isinstance(rows, list) or len(rows) != 14388:
        raise ValueError("Unexpected UK REPD project coverage")
    seen = set()
    for r in rows:
        ident, g = r.get("id"), r.get("geometry")
        if not isinstance(ident, str) or not re.fullmatch(r"uk-repd-\d+", ident) or ident in seen or not isinstance(g, list) or len(g) != 2 or not all(isinstance(v,(int,float)) and not isinstance(v,bool) and -180<=v<=180 for v in g) or not (-13<=g[0]<=6 and 48<=g[1]<=63) or r.get("country") not in ("England","Scotland","Wales") or not r.get("status") or "generation_mw" in r or "operational" in r:
            raise ValueError("Unsafe UK REPD project record")
        seen.add(ident)
    return True

def validate_intl_fuel(d):
    # F05: only the published shape with its source attributions may ship.
    if d.get("schema")!="nordl.intl-fuel.v1" or not d.get("europe",{}).get("items"):raise ValueError("International fuel file shape")
    if "Weekly Oil Bulletin" not in d["europe"].get("source",""):raise ValueError("EU bulletin attribution missing")
    if d.get("france") and "prix-carburants" not in d["france"].get("source",""):raise ValueError("French feed attribution missing")
def validate_economics(d):
    # CE12: the export must pass the same checks the exporter applies (shape, wording, provenance, attribution).
    from economics_export import validate
    validate(d)
def stage(root,out):
    root=root.resolve();out=out.resolve()
    if out==root or out.is_relative_to(root) or root.is_relative_to(out) or out.exists():raise ValueError("Use a new separate output directory")
    assert_public(root)
    validate_uk_repd(load(root/"data/uk-repd-projects-v1.json"))
    validate_intl_fuel(load(root/"data/intl-fuel-v1.json"))
    out.mkdir(parents=True)
    for p in SITE:copy(root,out,p)
    for p in DATA:copy(root,out,"data/"+p)
    # No private owner on the site, also when an older copy of a file came back in a merge
    from public_owners import FILES as OWNER_FILES, clean_file
    for name in OWNER_FILES:clean_file(out/"data"/name)
    # Today in energy: dated daily briefings written from data already published here (scripts/briefing.py)
    for p in sorted((root/"data/briefings").glob("*.json")):copy(root,out,"data/briefings/"+p.name)
    # World infrastructure map: points the map at the published grid and plant tiles (world-map-tiles.yml)
    for p in sorted([*(root/"data/world-map").glob("*.json"),*(root/"data/world-map").glob("*.bin")]):copy(root,out,"data/world-map/"+p.name)
    if (root/"data/economics-v1.json").exists():  # optional until the first export; validated before it ships
        validate_economics(load(root/"data/economics-v1.json"));copy(root,out,"data/economics-v1.json")
    for p in DOCS:copy(root,out,"docs/"+p)
    if (root/"data/entsog-gas-flows-v1.json").exists():  # ENTSOG TP, validated before it ships
        from entsog_flows import validate as validate_entsog
        validate_entsog(load(root/"data/entsog-gas-flows-v1.json"));copy(root,out,"data/entsog-gas-flows-v1.json")
    if (root/"data/entsog-gas-flows-hourly-v1.json").exists():
        from entsog_flows import validate as validate_entsog
        validate_entsog(load(root/"data/entsog-gas-flows-hourly-v1.json"),"hour");copy(root,out,"data/entsog-gas-flows-hourly-v1.json")
    if (root/"data/outages-large-v1.json").exists():  # ENTSO-E outages, optional until the first collection
        from large_outages import validate as validate_outages
        validate_outages(load(root/"data/outages-large-v1.json"));copy(root,out,"data/outages-large-v1.json")
    write_projection(root/"data",out/"data")
    geo=load(root/"data/weather-geography-v1.json")
    radar=geo.get("radar")
    if radar:
        name=radar["file"]
        if not re.fullmatch(r"radar-nordic-[a-f0-9]{16}\.png",name) or not radar["source"].startswith("https://api.met.no/weatherapi/radar/2.0/") or sha(root/"data"/name)!=radar["sha256"]:raise ValueError("Invalid MET radar provenance")
        copy(root,out,"data/"+name)
    manifest=load(root/"data/archive/index-v1.json")
    for item in manifest["partitions"]:
        kind,month=item["kind"],item["month"]
        if kind not in KINDS or not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])",month) or item["path"]!=f"archive/{kind}/{month}.json":raise ValueError("Unknown partition")
        p=root/"data"/item["path"];obj=load(p)
        if sha(p)!=item["sha256"] or len(obj["rows"])!=item["rows"] or obj["kind"]!=kind or obj["month"]!=month:raise ValueError("Archive checksum/identity mismatch")
        for r in obj["rows"]:
            if not r.get("attribution") or not r.get("license"):raise ValueError("Missing archive rights")
            if kind=="day-ahead" and not archived_price(r):raise ValueError("Unapproved price archive")
            if kind=="entsoe-series":
                category=r.get("kind");valid=(category=="day_ahead_load_forecast" and r.get("article")=="6.1.b" and r.get("zone") in SHARED_ZONES) or (category=="physical_flow" and r.get("article")=="12.1.g" and r.get("from") in SHARED_ZONES and r.get("to") in SHARED_ZONES)
                if not valid or r.get("source")!="https://transparency.entsoe.eu/" or r["license"]!="https://creativecommons.org/licenses/by/4.0/":raise ValueError("Unapproved ENTSO-E archive")
            if kind=="gas-storage" and r.get("source")!="https://agsi.gie.eu/":raise ValueError("Unapproved gas archive")
            if kind=="snow-water" and not r.get("source","").startswith("https://gts.nve.no/api/GridTimeSeries/"):raise ValueError("Unapproved snow archive")
            if kind=="weather-forecast" and r.get("source")!="https://api.met.no/weatherapi/locationforecast/2.0/":raise ValueError("Unapproved weather archive")
        copy(root,out,"data/"+item["path"])
    copy(root,out,"data/archive/index-v1.json")
    # Only publish the already licensed NVE register; curated third-party records remain private.
    from project_register import project_register
    (out/"data/energy-projects-v1.json").write_text(json.dumps(project_register(load(root/"data/nve-projects-v1.json")),ensure_ascii=False),encoding="utf-8")
    from last_weeks import stage as last_weeks
    last_weeks(root/"data",out/"data/last-weeks-v1.json")
    from planned_summary import stage as planned
    planned(root/"data",out/"data/planned-projects-v1.json")
    from uk_projects import summary as uk_summary
    (out/"data/uk-projects-summary-v1.json").write_text(json.dumps(uk_summary(load(root/"data/uk-repd-projects-v1.json")),ensure_ascii=False),encoding="utf-8")
    from nordic_observations import public_files
    from ssb_energy import public_files as ssb_files
    from energinet_energy import public_files as denmark_files
    from sodir_production import public_files as sodir_files
    from global_assets import public_files as global_files
    observations=[]
    for name in list(public_files(root/"data"))+list(ssb_files(root/"data"))+list(denmark_files(root/"data"))+list(sodir_files(root/"data"))+list(global_files(root/"data")):
        copy(root,out,"data/"+name)
        if name in OWNER_FILES:clean_file(out/"data"/name)
        item=load(root/"data"/name)
        observations.append({"path":name,"provider":item["provider"],"rows":len(item["rows"]),"generated":item.get("generated"),"month":item.get("month"),"year":item.get("year"),"license":item["license"],"attribution":item["attribution"],"sha256":sha(out/"data"/name)})
    # C09: eight-feed Fingrid projection, generated per build from the monthly archive (never committed).
    from fingrid_v2 import publish as publish_fingrid_v2
    publish_fingrid_v2(root/"data",out/"data/fingrid-v2.json")
    from hydapi_relationships import generate as generate_relationships
    from hydro_transfer_network import generate as generate_transfer
    for derived in (generate_relationships(out/"data"),generate_transfer(out/"data")):
        if derived:
            item=load(derived)
            observations.append({"path":derived.name,"provider":"nve-derived","rows":len(item["rows"]),"generated":item.get("generated"),"month":None,"license":item["license"],"attribution":item["attribution"],"sha256":sha(derived)})
    (out/"data/observations").mkdir(exist_ok=True)
    (out/"data/observations/index-v1.json").write_text(json.dumps({"schema_version":1,"datasets":observations},indent=2)+"\n",encoding="utf-8")
    generate(out)
    from osm_publication import stage_osm
    stage_osm(root/"data"/"osm-odbl",out/"data"/"osm-odbl")
    from gdw_publication import stage_gdw
    stage_gdw(root/"data"/"gdw",out/"data"/"gdw")
    from osm_grid_publication import stage_grid
    stage_grid(root/"data"/"osm-grid-odbl",out/"data"/"osm-grid-odbl")
    from osm_grid_expansion_publication import stage_expansion
    stage_expansion(root/"data"/"osm-grid-expansion-reviewed",out/"data"/"osm-grid-expansion")
    # Verified generator units are exposed through four on-demand inventories.
    # The 40,048-row source archive itself is not copied into the public artifact.
    from nacei_publication import validate as validate_nacei
    validate_nacei(load(root/"data/nacei-oilgas-2017-v1.json"))
    from gem_pipeline_publication import validate_files as validate_gem
    validate_gem(root/"data/gem-gas-202511")
    for name in ("gem-gas-pipelines-202511-v1.json","gem-gas-pipeline-routes-202511-v1.geojson"):
        copy(root,out,"data/gem-gas-202511/"+name)
    from eia_publication import stage as stage_eia
    stage_eia(root/"data",out/"data/eia860m")
    from solar_wind import stage as stage_solar_wind
    stage_solar_wind(root/"data",out/"data/solar-wind-v1.json")
    from wind_sun_summary import stage as stage_wind_sun
    stage_wind_sun(root/"data",out/"data/solar-wind-v1.json",out/"data/solar-wind-answer-v1.json")
    from weather_demand import stage as stage_weather_demand
    stage_weather_demand(root/"data",out/"data/weather-demand-v1.json")
    from oil_flow import stage as stage_oil_flow
    stage_oil_flow(root/"data",out/"data/oil-flow-v1.json")
    state=root/"data/eia-state-renewables-v1.json"
    if state.exists():
        from eia_state_renewables import validate as validate_state
        validate_state(load(state))
        copy(root,out,"data/eia-state-renewables-v1.json")
        # Same validated snapshot, alternate publication path for cached missing-file responses.
        (out/"data/eia-state-renewables-delivery-v1.json").write_bytes((out/"data/eia-state-renewables-v1.json").read_bytes())
    ember=root/"data/ember-renewables-v1.json"
    if ember.exists():
        from ember_renewables import validate as validate_ember
        validate_ember(load(ember))
        copy(root,out,"data/ember-renewables-v1.json")
    gbmix=root/"data/gb-renewable-mix-v1.json"
    if gbmix.exists():
        from gb_renewable_mix import validate as validate_gb_mix
        validate_gb_mix(load(gbmix))
        copy(root,out,"data/gb-renewable-mix-v1.json")
    # GB carbon intensity (NESO Carbon Intensity API, CC BY 4.0) and GB fuel mix (Elexon BMRS, open data).
    for name,module in (("gb-carbon-intensity-v1.json","gb_carbon_intensity"),("gb-fuel-mix-v1.json","gb_fuel_mix")):
        path=root/"data"/name
        if path.exists():
            __import__(module).validate(load(path))
            copy(root,out,"data/"+name)
    # Power cuts happening now, from the grid companies' open feeds. A page must not use it after its goodUntil.
    cuts=root/"data/outages-live-v1.json"
    if cuts.exists():
        from power_outages import validate as validate_outages
        validate_outages(load(cuts))
        copy(root,out,"data/outages-live-v1.json")
    # Europe grid layer (Energy-Charts, CC BY 4.0): optional until the first fetch writes it; validated before it ships.
    europe=root/"data/europe-grid-v1.json"
    if europe.exists():
        from europe_grid import validate as validate_europe_grid
        validate_europe_grid(load(europe))
        copy(root,out,"data/europe-grid-v1.json")
    usgrid=root/"data/us-grid-v1.json"
    if usgrid.exists():
        from eia930_us_grid import validate_public
        validate_public(load(usgrid))
        copy(root,out,"data/us-grid-v1.json")
    from grid_manufacturing_validation import validate as validate_manufacturing
    validate_manufacturing(load(root/"data/grid-manufacturing-projects-v1.json"))
    copy(root,out,"data/grid-manufacturing-projects-v1.json")
    from grid_supply_validation import validate as validate_grid_supply
    validate_grid_supply(load(root/"data/grid-supply-v1.json"))
    copy(root,out,"data/grid-supply-v1.json")
    ppi=root/"data/transformer-ppi-v1.json"
    if ppi.exists():
        from transformer_ppi_n53 import validate_public as validate_ppi
        validate_ppi(load(ppi))
        copy(root,out,"data/transformer-ppi-v1.json")
    imports=root/"data/equipment-port-imports-v1.json"
    if imports.exists():
        from equipment_port_imports_n53 import validate_public as validate_imports
        validate_imports(load(imports))
        copy(root,out,"data/equipment-port-imports-v1.json")
    procurement=root/"data/grid-procurement-v1.json"
    if procurement.exists():
        from ted_grid_procurement_n53 import validate_public as validate_procurement
        validate_procurement(load(procurement))
        copy(root,out,"data/grid-procurement-v1.json")
    labels=root/"data/census-trade-labels-v1.json"
    if labels.exists():
        from census_trade_labels_n57f import validate as validate_labels
        validate_labels(load(labels))
        copy(root,out,"data/census-trade-labels-v1.json")
    assert_public(out)
    print("Public artifact:",len(list(out.rglob("*.html"))),"HTML pages")
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--out",type=Path);p.add_argument("--check-only",action="store_true");a=p.parse_args()
    if a.check_only:assert_public(ROOT)
    else:stage(ROOT,a.out)
