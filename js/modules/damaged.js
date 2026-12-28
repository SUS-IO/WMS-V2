// Damaged Products Stock - kept separate from workshop stock. Maintained automatically from job-card spares.
import { sb, S, rpc, isWs, vehicleById, fetchAll, isAdmin, myWorkshopId, myWorkshopIds, eqCol, wsName, productById, userName, seesAll } from '../core/api.js';
import { h, pageHead, card, kpi, tabsBar, badge, btn, act, toast, promptBox } from '../core/ui.js';
import { dataTable } from '../core/table.js';
import { navigate } from '../core/router.js';
import { fmtDateTime, fmtNum, num } from '../core/format.js';

export async function render(ctx) {
  const jcVeh = new Map(); const root = h('div'); let bal = [], led = []; let cur = ctx.query.tab || 'balance';
  const wsFilter = seesAll() ? [{ key: 'workshop_id', label: 'All workshops', options: S.workshops.map((w) => ({ value: w.id, label: w.name })) }] : [];
  const prodCols = [
    { key: 'item', label: 'Item', value: (r) => productById(r.product_id)?.description || '', render: (r) => { const p = productById(r.product_id); return h('div', null, h('div', { class: 'cell-main' }, p?.description || '?'), h('div', { class: 'cell-sub mono' }, `${p?.item_code || ''}${p?.part_no ? ' · ' + p.part_no : ''}`)); } },
  ];
  const wsCol = seesAll() ? [{ key: 'workshop_id', label: 'Workshop', value: (r) => wsName(r.workshop_id) }] : [];
  const balT = dataTable({ exportName: 'damaged-stock', defaultSort: { key: 'item', dir: 'asc' }, searchPlaceholder: 'Search item...', filters: wsFilter,
    columns: [...prodCols, ...wsCol,
      { key: 'qty', label: 'Damaged qty', num: true, render: (r) => h('b', null, `${fmtNum(r.qty)} ${productById(r.product_id)?.base_uom || ''}`) },
      { key: 'updated_at', label: 'Last change', render: (r) => fmtDateTime(r.updated_at) },
      ...(isWs() ? [{ key: 'x', label: '', sortable: false, render: (r) => btn('To scrap queue', { cls: 'sm', icon: 'trash', onClick: act(async () => {
        const t = await promptBox({ title: 'Move to scrap queue', message: productById(r.product_id)?.description || '', label: 'Quantity to scrap', value: String(r.qty), multiline: false, confirmText: 'Move' }); if (!t) return;
        const q = num(t); if (!(q > 0)) throw new Error('Enter a quantity'); await rpc('scrap_queue_add', { p_product: r.product_id, p_qty: q }); toast('Moved to the scrap queue - create the scrap DC on the Scrap page'); await load();
      }) }) }] : [])],
    empty: { icon: 'alert', title: 'No damaged products', text: 'When a product marked "Spare needed" is used on a job card, the old part is counted here automatically.' } });
  const histT = dataTable({ exportName: 'damaged-history', defaultSort: { key: 'ts', dir: 'desc' }, searchPlaceholder: 'Search item, job card...', filters: wsFilter,
    columns: [{ key: 'ts', label: 'Date & time', render: (r) => fmtDateTime(r.ts) }, ...prodCols, ...wsCol,
      { key: 'qty', label: 'Change', num: true, render: (r) => h('b', { style: { color: Number(r.qty) > 0 ? 'var(--danger)' : 'var(--success)' } }, `${Number(r.qty) > 0 ? '+' : ''}${fmtNum(r.qty)}`) },
      { key: 'balance_qty', label: 'Balance', num: true, render: (r) => fmtNum(r.balance_qty) },
      { key: 'ref_no', label: 'Job card', render: (r) => (r.job_card_id ? h('a', { href: `#/jobcards/${r.job_card_id}`, class: 'mono', onClick: (e) => e.stopPropagation() }, r.ref_no) : r.ref_no || '') },
      { key: 'veh', label: 'Vehicle', value: (r) => vehicleById(jcVeh.get(r.job_card_id))?.reg_no || '', render: (r) => { const v = vehicleById(jcVeh.get(r.job_card_id)); return v ? h('span', { class: 'mono' }, v.reg_no) : '—'; } },
      { key: 'note', label: 'Reason' }, { key: 'by', label: 'By', value: (r) => userName(r.created_by) }],
    empty: { icon: 'history', title: 'No history yet' } });
  const tabs = tabsBar({ active: cur, tabs: [{ key: 'balance', label: 'Damaged stock' }, { key: 'history', label: 'History (audit)' }], onChange: (k) => { cur = k; apply(); } });
  const holder = h('div');
  const apply = () => holder.replaceChildren(cur === 'history' ? histT.el : balT.el);
  const k = h('div', { class: 'grid c3 mb' });
  async function load() {
    const ws = seesAll() ? null : myWorkshopIds();
    const q1 = sb.from('damaged_stock').select('*').gt('qty', 0); const q2 = sb.from('damaged_ledger').select('*').gte('ts', new Date(Date.now() - 183 * 86400000).toISOString()).order('ts', { ascending: false });   // history: last 6 months
    [bal, led] = await Promise.all([fetchAll(() => (ws ? eqCol(q1, 'workshop_id', ws) : q1)), fetchAll(() => (ws ? eqCol(q2, 'workshop_id', ws) : q2))]);
    const jids = [...new Set([...led, ...bal].map((x) => x.job_card_id).filter(Boolean))].filter((x) => !jcVeh.has(x));
    for (let i = 0; i < jids.length; i += 100) (await fetchAll(() => sb.from('job_cards').select('id,vehicle_id').in('id', jids.slice(i, i + 100)))).forEach((j) => jcVeh.set(j.id, j.vehicle_id));
    balT.setRows(bal); histT.setRows(led); apply();
    k.replaceChildren(kpi({ icon: 'alert', tone: 'red', label: 'Damaged items (distinct)', value: bal.length }), kpi({ icon: 'package', tone: 'amber', label: 'Total damaged qty', value: fmtNum(bal.reduce((a, r) => a + Number(r.qty), 0)) }), kpi({ icon: 'history', tone: 'blue', label: 'Movements recorded', value: led.length }));
  }
  await load();
  root.append(pageHead({ title: 'Damaged Products Stock', sub: `${seesAll() ? 'All workshops' : myWorkshopIds().map(wsName).join(', ')} - maintained automatically from job cards. Not part of workshop stock.` }), k, h('div', { class: 'card' }, h('div', { style: { padding: '0 12px' } }, tabs), holder));
  return { el: root, refresh: load };
}
