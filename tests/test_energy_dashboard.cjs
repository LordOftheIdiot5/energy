// Part 2C: compare only published intervals. Exercise the same archive as the map.
const assert = require('node:assert/strict');
const { plantCoverage, comparePeriods, priceScale } = require('../visual-terminal.js');
const plants = require('../data/global-plants-wri-v130.json');
const coverage = plantCoverage(plants);
assert.equal(coverage.get('region:World'), plants.rows.length);
assert.equal(coverage.get('country:NOR'), plants.rows.filter(r => r.country === 'NOR').length);
assert.equal(coverage.get('region:Europe'), undefined);
for (const bad of [{release:'2'}, {license:''}, {provider:''}, {rows:[]}]) {
  assert.equal(plantCoverage({...plants,...bad}).size, 0);
}

const hour = 3600000, t = Date.UTC(2026,11,15,22);
const series = (zone, values, unit='NOK/kWh') => ({
  zone, unit, values, times:values.map((_,i)=>t+i*hour), step:3600
});
const a=series('NO1', [0, -1]), b=series('NO2', [1, 2]);
const periods=comparePeriods('country:NOR', [a,b], t+1);
assert.equal(periods.current.start,t);
assert.equal(periods.next.start,t+hour);
assert.equal(periods.next.rows[0].value,-1);
assert.equal(comparePeriods('country:NOR',[a,b],t+hour).next,null);
assert.equal(comparePeriods('country:NOR',[a,series('NO2',[1])],t).next,null);
assert.equal(comparePeriods('country:NOR',[a,{...b,stale:true}],t).current.rows.length,1);
assert.equal(comparePeriods('country:NOR',[a,series('NO2',[1],'SEK/kWh')],t).current,null);
assert.equal(comparePeriods('country:NOR',[a,{...a,times:[t+hour,t+hour*2]}],t).next,null);
assert.equal(comparePeriods('country:NOR',[a],t-1).next,null);
assert.equal(comparePeriods('region:World',[a],t).current,null);
assert.deepEqual(priceScale([-1,0,3]),[{left:0,width:25},{left:25,width:0},{left:25,width:75}]);
assert.deepEqual(priceScale([0]),[{left:0,width:0}]);
console.log('PASS public WRI archive, country coverage, delivery periods and signed price bars');

// The prior interval must be adjacent, in the same units and for exactly the same zones.
const prior = rows=>comparePeriods('country:NOR', rows, t+hour).previous;
assert.equal(prior([a,b]).rows.find(r=>r.zone==='NO1').value,0);
assert.equal(prior([series('NO1',[-5,1])]).rows[0].value,-5);
assert.equal(prior([a,series('NO2',[1])]),null);
assert.equal(prior([{...a,times:[t-hour,t+hour]}]),null);
assert.equal(comparePeriods('country:NOR',[a],t).previous,null);
