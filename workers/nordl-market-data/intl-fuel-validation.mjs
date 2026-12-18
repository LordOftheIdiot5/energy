export function validateBatch(b, now=Date.now()) {
  if (!b || !['FR-GOV','EU-WOB'].includes(b.source_id) || !/^[a-f0-9]{64}$/.test(b.sha256)) throw Error('Invalid source or digest');
  const stamp = s => typeof s==='string' && /(?:Z|\+00:00)$/.test(s) && Number.isFinite(Date.parse(s)) && Date.parse(s)<=now;
  if (!stamp(b.retrieved_at) || !Array.isArray(b.observations) || b.observations.length<1 || b.observations.length>100 || !Array.isArray(b.stations) || b.stations.length>100) throw Error('Invalid batch');
  const ids=new Set();
  for(const s of b.stations){if(b.source_id!=='FR-GOV'||s.country!=='FR'||!/^FR:\d+$/.test(s.station_id)||ids.has(s.station_id))throw Error('Invalid station');ids.add(s.station_id);}
  const keys=new Set();
  for(const r of b.observations){
    const fr=b.source_id==='FR-GOV'; const p=fr?r.price_eur_litre:r.price;
    if(r.currency!=='EUR'||typeof p!=='number'||!Number.isFinite(p)||p<=0||!Number.isSafeInteger(Math.round(p*1e6))||Math.abs(p*1e6-Math.round(p*1e6))>1e-5)throw Error('Invalid price');
    if(fr){if(!ids.has(r.station_id)||!['diesel','petrol95','petrol98','e10','e85','lpg'].includes(r.fuel)||!stamp(r.reported_at)||Date.parse(r.reported_at)>Date.parse(b.retrieved_at)||p<0.1||p>5)throw Error('Invalid French observation');}
    else if(!/^[A-Z]{2,3}$/.test(r.region)||!['euro95','diesel','heating_oil','fuel_oil_1','fuel_oil_2','LPG'].includes(r.fuel)||!['inclusive','exclusive'].includes(r.tax_basis)||!['litre','tonne'].includes(r.unit)||!/^\d{4}-\d{2}-\d{2}$/.test(r.date)||!Number.isFinite(Date.parse(r.date))||new Date(r.date).toISOString().slice(0,10)!==r.date||r.date>b.retrieved_at.slice(0,10))throw Error('Invalid EU observation');
    const k=JSON.stringify(fr?[r.station_id,r.fuel,r.reported_at]:[r.region,r.fuel,r.date,r.tax_basis]);if(keys.has(k))throw Error('Duplicate observation');keys.add(k);
  }
  return b;
}
