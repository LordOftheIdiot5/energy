// A made-up ENTSOG daily file for the gas tests, ending `ago` days before `now`. Values are GWh per gas day and are not real.
const F = ['production', 'lng', 'storageWithdrawal', 'imports', 'otherEntry', 'storageInjection', 'finalConsumers', 'distribution', 'exports', 'otherExit'];
const iso = t => new Date(t).toISOString();
module.exports = function flows(now, change = () => { }) {
  const newest = Date.parse(iso(now - 36 * 3600e3).slice(0, 10)), days = Array.from({ length: 29 }, (_, i) => iso(newest - (28 - i) * 864e5).slice(0, 10));
  const country = (name, base, pipe) => ({ name, incomplete: {}, neighbours: pipe ? { unspecified: days.map(d => [d, pipe, null]) } : {}, rows: days.map(d => [d, ...F.map(f => base[f] == null ? null : base[f]), 'provisional']) });
  const countries = {
    UK: country('United Kingdom', { production: 430, lng: 1000, storageWithdrawal: 170, imports: 1200, storageInjection: 30, finalConsumers: 600, distribution: 1900, exports: 390 }, 900),
    FR: country('France', { lng: 800, storageWithdrawal: 570, imports: 540, storageInjection: 18, finalConsumers: 500, distribution: 1000, exports: 400 }, 500),
    DE: country('Germany', { production: 100, lng: 440, storageWithdrawal: 420, imports: 4700, storageInjection: 129, finalConsumers: 640, exports: 450 }, 2500),
    AT: country('Austria', { imports: 200, exports: 3 }),
    LV: country('Latvia', { storageWithdrawal: 22, imports: 27, finalConsumers: 40, exports: 0 }),
  };
  const doc = { schemaVersion: 1, provider: 'ENTSOG Transparency Platform', unit: 'GWh/d', attribution: 'ENTSOG TP [test] https://transparency.entsog.eu/', collectedAt: iso(newest + 864e5 + (5 + 20) * 3600e3),
    rowFields: ['gasDay', ...F, 'status'], neighbourFields: ['gasDay', 'imports', 'exports'], days, countries };
  const set = (cc, day, values) => { const r = countries[cc].rows[days.indexOf(day)]; Object.entries(values).forEach(([f, v]) => { r[F.indexOf(f) + 1] = v; }); };
  change({ doc, days, set, countries });
  return doc;
};
