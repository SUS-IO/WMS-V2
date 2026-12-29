// Dashboard: (1) workshop x activity matrix for one date  (2) vehicle x date spend matrix
import { sb, S, fetchAll, vehicleById } from '../core/api.js';
import { h, card, btn, inp, field, toast, act } from '../core/ui.js';
import { fmtMoney, fmtNum, toDateInput, downloadFile, toCSV, round } from '../core/format.js';

const dayStart = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 0, 0, 0, 0); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const key = (d) => toDateInput(d);
async function inChunks(ids, fn) { const out = []; for (let i = 0; i < ids.length; i += 80) out.push(...await fn(ids.slice(i, i + 80))); return out; }
const sum = (a, f) => a.reduce((t, x) => t + Number(f(x) || 0), 0);

// money spent on job cards = spare value (not voided) + petty cash
async function jobCardSpend(cards) {
  const ids = cards.map((c) => c.id); const amt = new Map(cards.map((c) => [c.id, 0]));
  (await inChunks(ids, (c) => fetchAll(() => sb.from('jc_spares').select('job_card_id, amount, voided').in('job_card_id', c).eq('voided', false)))).forEach((s) => amt.set(s.job_card_id, (amt.get(s.job_card_id) || 0) + Number(s.amount)));
  (await inChunks(ids, (c) => fetchAll(() => sb.from('petty_cash').select('card_id, amount').eq('card_kind', 'job_card').in('card_id', c)))).forEach((p) => amt.set(p.card_id, (amt.get(p.card_id) || 0) + Number(p.amount)));
  return amt;
}
async function cjcSpend(cards) {
  const ids = cards.map((c) => c.id); const amt = new Map(cards.map((c) => [c.id, 0]));
  (await inChunks(ids, (c) => fetchAll(() => sb.from('cjc_spares').select('cjc_id, amount').in('cjc_id', c)))).forEach((s) => amt.set(s.cjc_id, (amt.get(s.cjc_id) || 0) + Number(s.amount)));
  (await inChunks(ids, (c) => fetchAll(() => sb.from('petty_cash').select('card_id, amount').eq('card_kind', 'consumable').in('card_id', c)))).forEach((p) => amt.set(p.card_id, (amt.get(p.card_id) || 0) + Number(p.amount)));
  return amt;
}

export function matrixCards(mod = null) {
  /* ------------------------------------------------ 1. workshops x activity for one date */
  let mode = 'count'; let data = null;
  const date = inp({ type: 'date', value: key(new Date()) });
  const radio = (v, label) => h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' } }, h('input', { type: 'radio', name: 'dm-mode', value: v, checked: v === mode || null, onChange: () => { mode = v; paint1(); } }), label);
  const wrap1 = h('div', { class: 'table-wrap auto' });
  const COLS = [['fmrf', 'Facility MRFs', false], ['mrf', 'Material Requests', false], ['dc', 'Delivery Challans received', true], ['jc', 'Job Cards', true], ['os', 'Outsourcing Job Cards', true], ['cj', 'Consumable Job Cards', true], ['fj', 'Facility Job Cards', true], ['sj', 'Spare Job Cards', true]];

  async function load1() {
    const a = dayStart(date.value || key(new Date())); const b = addDays(a, 1); const A = a.toISOString(); const B = b.toISOString();
    const [mrfs, lines, jcs, cjcs] = await Promise.all([
      fetchAll(() => sb.from('mrfs').select('id, workshop_id, mrf_type').gte('sent_at', A).lt('sent_at', B)),
      fetchAll(() => sb.from('dc_lines').select('dc_id, amount, acked_at, delivery_challans(workshop_id)').gte('acked_at', A).lt('acked_at', B)),
      fetchAll(() => sb.from('job_cards').select('id, workshop_id, jc_type').neq('status', 'draft').gte('opened_at', A).lt('opened_at', B)),
      fetchAll(() => sb.from('consumable_jcs').select('id, workshop_id, card_type').neq('status', 'draft').gte('opened_at', A).lt('opened_at', B))]);
    const [ja, ca] = await Promise.all([jobCardSpend(jcs), cjcSpend(cjcs)]);
    const rows = S.workshops.filter((w) => w.active && (!mod || (w.module || 'workshop') === mod)).map((w) => {
      const r = { id: w.id, name: w.name, n: {}, v: {} }; COLS.forEach(([k]) => { r.n[k] = 0; r.v[k] = 0; });
      mrfs.filter((m) => m.workshop_id === w.id).forEach((m) => { r.n[m.mrf_type === 'facility' ? 'fmrf' : 'mrf']++; });
      const dcs = new Set(); lines.filter((l) => l.delivery_challans?.workshop_id === w.id).forEach((l) => { dcs.add(l.dc_id); r.v.dc += Number(l.amount); }); r.n.dc = dcs.size;
      jcs.filter((c) => c.workshop_id === w.id).forEach((c) => { const k = c.jc_type === 'outsourcing' ? 'os' : 'jc'; r.n[k]++; r.v[k] += ja.get(c.id) || 0; });
      cjcs.filter((c) => c.workshop_id === w.id).forEach((c) => { const k = c.card_type === 'facility' ? 'fj' : c.card_type === 'spare' ? 'sj' : 'cj'; r.n[k]++; r.v[k] += ca.get(c.id) || 0; });
      return r;
    });
    data = { rows, day: date.value };
    paint1();
  }
  function paint1() {
    if (!data) return;
    const amountMode = mode === 'amount';
    const cell = (r, [k, , hasAmt]) => (amountMode ? (hasAmt ? fmtMoney(r.v[k]) : '') : fmtNum(r.n[k]));
    const tot = { n: {}, v: {} }; COLS.forEach(([k]) => { tot.n[k] = sum(data.rows, (r) => r.n[k]); tot.v[k] = sum(data.rows, (r) => r.v[k]); });
    wrap1.replaceChildren(h('table', { class: 'dt', style: { minWidth: '900px' } },
      h('thead', null, h('tr', null, h('th', null, 'Workshop'), COLS.map((c) => h('th', { class: 'num' }, c[1])))),
      h('tbody', null, data.rows.map((r) => h('tr', null, h('td', null, h('b', null, r.name)), COLS.map((c) => h('td', { class: 'num' }, cell(r, c))))),
        h('tr', { style: { fontWeight: 700, background: 'var(--surface-2)' } }, h('td', null, 'Total'), COLS.map((c) => h('td', { class: 'num' }, cell(tot, c)))))));
  }
  const csv1 = () => { if (!data) return; const amountMode = mode === 'amount';
    downloadFile(`Workshop-day-matrix-${data.day}-${mode}.csv`, toCSV([['Workshop', ...COLS.map((c) => c[1])], ...data.rows.map((r) => [r.name, ...COLS.map((c) => (amountMode ? (c[2] ? round(r.v[c[0]], 2) : '') : r.n[c[0]]))])])); };
  const body1 = h('div', { class: 'col' },
    h('div', { class: 'row', style: { gap: '16px', alignItems: 'flex-end', flexWrap: 'wrap' } }, h('div', { style: { minWidth: '170px' } }, field('Date', date)), h('div', { class: 'row', style: { gap: '18px', paddingBottom: '8px' } }, radio('count', 'Count'), radio('amount', 'Amount')),
      btn('Show', { cls: 'primary', onClick: act(load1) }), btn('Download', { cls: 'ghost', icon: 'download', onClick: csv1 })),
    h('div', { class: 'small muted' }, 'Counts are for the chosen day: MRFs by the day they were sent to the store, challans by the day the workshop received (acknowledged) them, job cards by the day they were raised (opened). Amount = spares value + petty cash for job cards, challan value for received challans; MRFs have no amount.'),
    wrap1);
  date.addEventListener('change', () => act(load1)());

  /* ------------------------------------------------ 2. vehicles x dates spend */
  const from = inp({ type: 'date', value: key(addDays(new Date(), -6)) }); const to = inp({ type: 'date', value: key(new Date()) });
  const hideZero = h('input', { type: 'checkbox', onChange: () => paint2() });
  const wrap2 = h('div', { class: 'table-wrap auto' }); let d2 = null;
  async function load2() {
    const a = dayStart(from.value); const last = dayStart(to.value);
    if (!(a <= last)) throw new Error('"From" date must be on or before "To" date');
    const days = []; for (let d = new Date(a); d <= last; d = addDays(d, 1)) days.push(key(d));
    if (days.length > 92) throw new Error('Please choose a range of at most 92 days');
    const cards = await fetchAll(() => sb.from('job_cards').select('id, vehicle_id, opened_at').neq('status', 'draft').gte('opened_at', a.toISOString()).lt('opened_at', addDays(last, 1).toISOString()));
    const amt = await jobCardSpend(cards);
    const m = new Map(); // vehicle -> day -> amount
    cards.forEach((c) => { const dk = key(new Date(c.opened_at)); const row = m.get(c.vehicle_id) || m.set(c.vehicle_id, new Map()).get(c.vehicle_id); row.set(dk, (row.get(dk) || 0) + (amt.get(c.id) || 0)); });
    d2 = { days, m }; paint2();
  }
  function paint2() {
    if (!d2) return; const { days, m } = d2;
    let vs = S.vehicles.filter((v) => (v.active || m.has(v.id)) && (!mod || (v.module || 'workshop') === mod)).slice().sort((x, y) => String(x.reg_no).localeCompare(String(y.reg_no)));
    const rowTot = (v) => sum(days, (d) => m.get(v.id)?.get(d)); if (hideZero.checked) vs = vs.filter((v) => rowTot(v) > 0);
    const colTot = days.map((d) => sum(vs, (v) => m.get(v.id)?.get(d)));
    const short = (d) => d.slice(8, 10) + '-' + d.slice(5, 7);
    wrap2.replaceChildren(h('table', { class: 'dt', style: { minWidth: `${260 + days.length * 78}px` } },
      h('thead', null, h('tr', null, h('th', { class: 'sticky-l' }, 'Vehicle'), days.map((d) => h('th', { class: 'num', title: d }, short(d))), h('th', { class: 'num' }, 'Total'))),
      h('tbody', null, vs.map((v) => h('tr', null, h('td', { class: 'sticky-l' }, h('b', null, v.reg_no)), days.map((d) => { const x = m.get(v.id)?.get(d); return h('td', { class: 'num' }, x ? fmtMoney(x) : ''); }), h('td', { class: 'num' }, h('b', null, rowTot(v) ? fmtMoney(rowTot(v)) : '')))),
        h('tr', { style: { fontWeight: 700, background: 'var(--surface-2)' } }, h('td', { class: 'sticky-l' }, 'Total'), colTot.map((x) => h('td', { class: 'num' }, x ? fmtMoney(x) : '')), h('td', { class: 'num' }, fmtMoney(sum(colTot, (x) => x)))))));
    d2.view = { vs, rowTot };
  }
  const csv2 = () => { if (!d2?.view) return; const { days } = d2; const { vs, rowTot } = d2.view;
    downloadFile(`Vehicle-spend-${from.value}-to-${to.value}.csv`, toCSV([['Vehicle', ...days, 'Total'], ...vs.map((v) => [v.reg_no, ...days.map((d) => round(d2.m.get(v.id)?.get(d) || 0, 2)), round(rowTot(v), 2)])])); };
  const body2 = h('div', { class: 'col' },
    h('div', { class: 'row', style: { gap: '16px', alignItems: 'flex-end', flexWrap: 'wrap' } }, h('div', { style: { minWidth: '160px' } }, field('From', from)), h('div', { style: { minWidth: '160px' } }, field('To', to)),
      h('label', { style: { display: 'inline-flex', gap: '6px', alignItems: 'center', paddingBottom: '8px' } }, hideZero, 'Hide vehicles with no spend'),
      btn('Show', { cls: 'primary', onClick: act(load2) }), btn('Download', { cls: 'ghost', icon: 'download', onClick: csv2 })),
    h('div', { class: 'small muted' }, 'Amount = spares value + petty cash of the job cards (regular and outsourcing) raised for the vehicle on that date. Man-hours are not included.'),
    wrap2);

  const el = h('div', { class: 'col mt' }, card({ title: 'Workshop activity for a date', body: body1 }), card({ title: 'Vehicle spend by date (job cards)', body: body2 }));
  load1().catch((e) => toast(e.message || 'Could not load the workshop table', 'err'));
  load2().catch((e) => toast(e.message || 'Could not load the vehicle table', 'err'));
  return el;
}
