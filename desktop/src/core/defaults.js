// Factory worksheet shape, re-rate defaults, and the migrate() upgrade path.

import { uid, clone } from './utils.js';

export function FACTORY_RERATE() {
  var f = [
    { id: uid(), label: 'Min', value: 0.12 },
    { id: uid(), label: 'Max', value: 0.25 },
    { id: uid(), label: 'Selected 1st mil', value: 0.20 }
  ];
  var l = [{ id: uid(), label: '15M', actual: null }];
  var L = l[0].id;
  var il = [
    { id: uid(), label: 'Min ILF', vals: {} },
    { id: uid(), label: 'Target ILF', vals: {} },
    { id: uid(), label: 'Max ILF', vals: {} },
    { id: uid(), label: 'Selected ILF', vals: {} }
  ];
  il[0].vals[L] = 3.15; il[1].vals[L] = 4.50; il[2].vals[L] = null; il[3].vals[L] = 4.00;
  return {
    primary: null, primaryLabel: '1/2/2/1 primary CGL premium',
    factors: f, selFactor: f[2].id,
    hnoaPct: 30, hnoaBasis: 'auto',
    autoClasses: ['Light', 'Medium', 'Heavy', 'X-Heavy'].map(function (n) { return { id: uid(), label: n, count: null, rate: null }; }),
    limits: l, selLimit: L, ilfs: il, selIlf: il[3].id,
    scenarios: []
  };
}

export function table(cols, rows) {
  var c = cols.map(function (x) { return { id: uid(), label: x }; });
  return {
    cols: c,
    rows: (rows || []).map(function (r) {
      var o = { id: uid(), cells: {} };
      c.forEach(function (cc, i) { o.cells[cc.id] = r[i] || ''; });
      return o;
    })
  };
}

export function yrs() {
  return ['20-21', '21-22', '22-23', '23-24', '24-25', '25-26'].map(function (y) { return { id: uid(), year: y, html: '' }; });
}

// Build a fresh worksheet. Pass the user's saved re-rate defaults (or null for factory).
export function newWorksheet(myDefaults) {
  var rr = clone(myDefaults || FACTORY_RERATE());
  rr.primary = null;
  rr.limits.forEach(function (l) { l.actual = null; });
  rr.autoClasses.forEach(function (a) { a.count = null; });
  return {
    v: 1, id: uid(), created: Date.now(), updated: Date.now(),
    header: [['Account', ''], ['Reference #', ''], ['Agency', ''], ['Policy period', ''], ['Producer', ''], ['Layer', ''], ['SIC code classification', ''], ['Underwriter', '']]
      .map(function (p) { return { id: uid(), k: p[0], v: p[1] }; }),
    sections: [
      { id: uid(), type: 'rich', title: 'Operations / risk overview', html: '' },
      { id: uid(), type: 'losses', title: 'Loss history', groups: [{ id: uid(), name: 'CGL', rows: yrs() }, { id: uid(), name: 'UMB', rows: yrs() }] },
      { id: uid(), type: 'rich', title: 'Strategies applicable', html: '' },
      { id: uid(), type: 'rich', title: 'Strategy adherence | Guideline - risk specific', html: '' },
      { id: uid(), type: 'rich', title: 'Underlying structure', html: '' },
      { id: uid(), type: 'rich', title: 'Underlying forms', html: '' },
      { id: uid(), type: 'twocol', title: 'Exposures - controls', lt: 'Exposures', rt: 'Controls', left: '', right: '' },
      { id: uid(), type: 'kv', title: 'Pricing - six box', rows: [['Six box category', 'Retail category'], ['Sales band', 'Under 75M gross sales'], ['First mil factor range', '.30 to .40'], ['ILFs for first 5M excess', '1.95 to 3.10'], ['Target ILF', '2.30'], ['Lead 5M technical price', '$10,025 to $21,249']]
          .map(function (p) { return { id: uid(), k: p[0], v: p[1] }; }) },
      { id: uid(), type: 'rich', title: 'Pricing notes', html: '' }
    ],
    rerate: rr,
    renewal_of: '',      // optional worksheet id this account renews (Time Machine pairing)
    attachment_ids: [],  // Loss Run Vault references (files live outside the JSON)
    sheets: {
      pricing: table(['Layer', 'Limit', 'Excess of', 'Carrier', 'Premium', 'Notes'], [['Lead', '', '', '', '', ''], ['', '', '', '', '', '']]),
      schedule: table(['Coverage', 'Carrier', 'Policy period', 'Limits', 'Premium', 'Notes'], [['General liability', '', '', '', '', ''], ['Auto liability', '', '', '', '', ''], ['Employers liability', '', '', '', '', '']]),
      auto: table(['Unit', 'Year', 'Make / model', 'Class', 'Garaging', 'Notes'], [['1', '', '', 'Light', '', ''], ['2', '', '', '', '', '']]),
      losses: table(['Policy year', 'Coverage', 'Date of loss', 'Description', 'Paid', 'Reserve', 'Incurred', 'Status'], [['', '', '', '', '', '', '', ''], ['', '', '', '', '', '', '', '']]),
      named: table(['Named insured', 'FEIN', 'Address', 'Operations', 'Notes'], [['', '', '', '', '']])
    }
  };
}

export function wsName(st) {
  var a = (st.header || []).filter(function (h) { return /account/i.test(h.k); })[0];
  return (a && a.v.trim()) || 'Untitled account';
}

// Fill in anything missing from an older/partial worksheet so the UI never hits undefined.
export function migrate(st) {
  var d = newWorksheet(null);
  ['header', 'sections', 'rerate', 'sheets'].forEach(function (k) { if (!st[k]) st[k] = d[k]; });
  ['pricing', 'schedule', 'auto', 'losses', 'named'].forEach(function (k) { if (!st.sheets[k]) st.sheets[k] = d.sheets[k]; });
  var r = st.rerate, dr = d.rerate;
  Object.keys(dr).forEach(function (k) { if (r[k] === undefined) r[k] = dr[k]; });
  if (st.renewal_of === undefined) st.renewal_of = '';
  if (!Array.isArray(st.attachment_ids)) st.attachment_ids = [];
  if (!st.id) st.id = uid();
  return st;
}
