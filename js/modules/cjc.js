// Consumable Job Cards (many vehicles), Facility Job Cards (no vehicle) and Spare Job Cards (refurbish a damaged item) - same table, card_type decides.
// Both: spares from workshop stock + man-hours (multi-select), approval by the workshop manager.
import { attachmentsCard, pettyCashCard } from '../core/attach.js';
import { sb, S, run, rpc, fetchAll, isAdmin, isWs, isManager, myWorkshopId, wsById, wsName, productById, vehicleById, employeeById, userName, storeName, dropdown, lockDoc, unlockDoc, seesAll, isViewer, eqCol, myWorkshopIds, myStoreIds, pgArr, isMyWs, wsModule, mgrTitle, assetById, assetOptions, unitLabel, setting } from '../core/api.js';
import { h, pageHead, card, btn, iconBtn, modal, field, inp, textarea, act, toast, statusBadge, badge, confirmBox, promptBox, banner, kv, tabsBar, emptyState } from '../core/ui.js';
import { selectBox } from '../core/select.js';
import { dataTable } from '../core/table.js';
import { rangeBar, searchIds, orderBy, sortOf, countOf, MIN_SEARCH } from '../core/paged.js';
import { navigate, replacePath } from '../core/router.js';
import { printPreview, docHeader, docFooter, box } from '../core/print.js';
import { sendBackNotes } from '../core/sendback.js';
import { wtPicker, wtHint, wtCheck, wtSave, wtCell, wtMandatory as wtM0 } from '../core/worktype.js';
import { fmtDateTime, fmtNum, fmtMoney, fmtQty, fmtDuration, toLocalInput, fromLocalInput, num, esc } from '../core/format.js';

// spare types the admin has ticked (consumable tick for Consumable cards, facility tick for Facility cards)
const allowedTypes = (type) => new Set(S.dropdowns.filter((d) => d.category === 'spare_type' && (type === 'facility' ? d.facility : d.consumable) && d.active).map((d) => d.value));
const NAME = (type) => ({ facility: 'Facility job card', spare: 'Spare job card' }[type] || 'Consumable job card');
const BASE = (type) => ({ facility: '/fjc', spare: '/sjc' }[type] || '/cjc');
// BOV / RC Bin: what is mandatory is set by the admin (Settings)
const modRule = (wsId, name) => { const m = wsModule(wsId); return m === 'workshop' || setting(`${m}_${name}_mandatory`, true) !== false; };
const unitWord = (wsId) => ({ bov: 'vehicle / asset', rcbin: 'asset' }[wsModule(wsId)] || 'vehicle');
const TITLE = { consumable: 'Consumable Job Cards', facility: 'Facility Job Cards', spare: 'Spare Job Cards' };

/* =================================================================== LIST */
export const list = (ctx) => listCards(ctx, 'consumable');
export const listFacility = (ctx) => listCards(ctx, 'facility');
export const listSpare = (ctx) => listCards(ctx, 'spare');

async function listCards(ctx, type) {
  const F = type !== 'consumable'; const root = h('div'); let cur = ctx.query.tab || 'all'; let vcount = new Map();
  const DATED = new Set(['all', 'finalized', 'home']);
  const rb = rangeBar({ onApply: () => tbl.reset() });
  const sync = () => rb.show(DATED.has(cur), DATED.has(cur) ? '' : 'All items on this tab are shown, whatever their date.');
  const tabs = tabsBar({ active: cur, tabs: [{ key: 'all', label: 'All' }, { key: 'draft', label: 'Pending drafts' }, { key: 'open', label: 'Open' }, { key: 'completed', label: 'Awaiting approval' }, { key: 'finalized', label: 'Finalized' }, ...(isWs() && !F ? [{ key: 'home', label: 'Our vehicles elsewhere' }] : [])], onChange: (k) => { cur = k; sync(); tbl.reset(); } });
  const columns = [
      { key: 'cjc_no', label: 'Card no', sk: 'cjc_no', render: (r) => h('span', { class: 'cell-main mono' }, r.cjc_no || 'DRAFT') },
      ...(seesAll() ? [{ key: 'workshop_id', label: 'Workshop', value: (r) => wsName(r.workshop_id) }] : []),
      ...(F ? [] : [{ key: 'veh', label: isWs() && wsModule(myWorkshopId()) !== 'workshop' ? 'Lines' : 'Vehicles', num: true, value: (r) => vcount.get(r.id) || 0 }]),
      { key: 'remarks', label: type === 'spare' ? 'Refurbishing work' : F ? 'Work / facility' : 'Remarks', render: (r) => h('div', { style: { maxWidth: '320px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, r.remarks || '—') },
      { key: 'petty_total', label: 'Petty cash', num: true, render: (r) => (r.petty_total > 0 ? badge(fmtMoney(r.petty_total), 'warn', true) : '—') },
      { key: 'status', label: 'Status', render: (r) => statusBadge('jc', r.status) },
      { key: 'created_at', label: 'Created', sk: 'created_at', render: (r) => h('div', null, h('div', null, fmtDateTime(r.opened_at || r.created_at)), h('div', { class: 'cell-sub' }, userName(r.created_by))) },
      { key: 'completed_at', label: 'Completed', render: (r) => (r.completed_at ? fmtDateTime(r.completed_at) : '—') },
  ];
  const mineWs = () => (isWs() ? myWorkshopIds() : null);
  const tbl = dataTable({
    exportName: type + '-job-cards', defaultSort: { key: 'created_at', dir: 'desc' }, searchPlaceholder: `Search ${NAME(type).toLowerCase()} no or vehicle (3+ letters)...`, pageSize: 50,
    rowClass: (r) => (r.status === 'completed' ? 'row-warn' : ''),
    filters: [...(seesAll() ? [{ key: 'workshop_id', label: 'All workshops', options: S.workshops.map((w) => ({ value: w.id, label: w.name })) }] : []), { key: 'petty', label: 'Petty cash: all cards', options: [{ value: 'yes', label: 'With petty cash' }, { value: 'no', label: 'Without petty cash' }] }],
    columns,
    server: { async fetch({ from, to, q, sort, filters }) {
      let qy;
      if (cur === 'home') {
        const r = rb.range(); const t = (q || '').trim();
        qy = sb.rpc('cjc_home_list', { p_type: type, p_from: r?.from || null, p_to: r?.to || null, p_q: t.length >= MIN_SEARCH ? t : null });
      } else {
        qy = sb.from('consumable_jcs').select('*').eq('card_type', type);
        const ws = mineWs() || filters.workshop_id; if (ws) qy = eqCol(qy, 'workshop_id', ws);
        if (cur !== 'all') qy = qy.eq('status', cur);
        if (DATED.has(cur)) qy = rb.apply(qy, 'created_at');
        { const ids = await searchIds('cjc', q); if (ids && !ids.length) return []; if (ids) qy = qy.in('id', ids); }
      }
      if (filters.petty === 'yes') qy = qy.gt('petty_total', 0); else if (filters.petty === 'no') qy = qy.eq('petty_total', 0);
      if (cur === 'home' && filters.workshop_id) qy = eqCol(qy, 'workshop_id', filters.workshop_id);
      const rows = await run(orderBy(qy, sortOf(sort, columns), 'created_at').range(from, to));
      if (!F && rows.length) {   // vehicle counts for this page only
        const vs = await run(sb.from('cjc_vehicles').select('cjc_id').in('cjc_id', rows.map((r) => r.id)));
        vcount = new Map(); vs.forEach((v) => vcount.set(v.cjc_id, (vcount.get(v.cjc_id) || 0) + 1));
      }
      return rows;
    } },
    isFiltered: () => DATED.has(cur),
    onRowClick: (r) => navigate(`${BASE(type)}/${r.id}`),
    toolbar: isWs() ? [btn(`New ${NAME(type).toLowerCase()}`, { cls: 'primary sm', icon: 'plus', onClick: act(newCard) })] : [],
    empty: type === 'spare' ? { icon: 'layers', title: 'No spare job cards', text: 'Refurbish damaged items: take them from damaged stock, record man-hours and materials, and the refurbished quantity returns to workshop stock.' } : F ? { icon: 'layers', title: 'No facility job cards', text: 'Record man-hours and materials used on workshop facilities (no vehicle).' } : { icon: 'layers', title: 'No consumable job cards', text: 'Use one card to record oil, grease and other consumables across many vehicles.' },
  });
  async function newCard() { const id = await rpc('cjc_create', { p_type: type }); navigate(`${BASE(type)}/${id}`); }
  async function counts() {
    const c = {};
    await Promise.all(['draft', 'open', 'completed'].map(async (st) => {
      let qy = sb.from('consumable_jcs').select('id', { count: 'exact', head: true }).eq('card_type', type).eq('status', st); if (mineWs()) qy = eqCol(qy, 'workshop_id', mineWs());
      try { c[st] = await countOf(qy); } catch { /* ignore */ }
    }));
    tabs.setCounts(c);
  }
  async function load() { await Promise.all([tbl.reload(), counts()]); }
  sync();
  root.append(pageHead({ title: TITLE[type], sub: seesAll() ? 'All workshops' : `${wsName(myWorkshopId())} - ${type === 'spare' ? 'refurbish damaged items; refurbished quantity goes back into workshop stock.' : F ? 'man-hours and materials for workshop facilities, no vehicle.' : 'one card, many vehicles, consumables from workshop stock.'}` }), h('div', { class: 'card' }, h('div', { style: { padding: '0 12px' } }, tabs), tbl.el));
  await Promise.all([tbl.reset(), counts()]);
  return { el: root, refresh: load };
}

/* =================================================================== DETAIL */
export function cjcPrintHtml(c, vehicles, spares, manhours, petty = []) {
  const F = () => c.card_type !== 'consumable'; const nm = () => NAME(c.card_type);
    const live = manhours.filter((m) => !m.voided); const blank = (n, k) => Array.from({ length: n }, () => `<tr class="blankrow">${'<td></td>'.repeat(k)}</tr>`).join('');
    const vrows = F()
      ? spares.map((s) => { const p = productById(s.product_id); return `<tr><td>${esc(p?.description)}</td><td>${esc(p?.item_code)}</td><td class="num">${fmtNum(s.qty)}</td><td>${esc(p?.base_uom)}</td></tr>`; })
      : vehicles.flatMap((cv) => { const unit = unitLabel(cv); const ss = spares.filter((s) => s.cjc_vehicle_id === cv.id);
          if (!ss.length) return [`<tr><td>${esc(unit)}</td><td></td><td></td><td></td><td></td></tr>`];
          return ss.map((s, i) => { const p = productById(s.product_id); return `<tr><td>${i === 0 ? esc(unit) : ''}</td><td>${esc(p?.description)}</td><td>${esc(p?.item_code)}</td><td class="num">${fmtNum(s.qty)}</td><td>${esc(p?.base_uom)}</td></tr>`; }); });
    const homeNote = F() ? '' : (() => { const hs = vehicles.map((cv) => vehicleById(cv.vehicle_id)).filter((v) => v?.home_workshop_id && v.home_workshop_id !== c.workshop_id); return hs.length ? `<div class="note"><b>Home workshop:</b> ${hs.map((v) => `${esc(v.reg_no)} - ${esc(wsName(v.home_workshop_id))}`).join('; ')}</div>` : ''; })();
    const table = F()
      ? `<table><thead><tr><th>Material consumed</th><th>Item code</th><th class="num">Qty</th><th>Unit</th></tr></thead><tbody>${vrows.join('')}${blank(Math.max(2, 8 - vrows.length), 4)}</tbody></table>`
      : `<table><thead><tr><th style="width:18%">${esc({ bov: 'Vehicle / Asset', rcbin: 'Asset' }[wsModule(c.workshop_id)] || 'Vehicle')}</th><th>Spare consumed</th><th>Item code</th><th class="num">Qty</th><th>Unit</th></tr></thead><tbody>${vrows.join('')}${blank(Math.max(2, 8 - vrows.length), 5)}</tbody></table>`;
    const html = `${docHeader({ title: nm(), no: c.cjc_no, status: c.status === 'draft' ? 'Draft' : c.status })}
      <div class="grid3">${box('Workshop', `<div class="big">${esc(wsName(c.workshop_id))}</div>${esc(wsById(c.workshop_id)?.address || '')}`)}${box('Created', `${esc(c.opened_at ? fmtDateTime(c.opened_at) : fmtDateTime(new Date()))}<br>${esc(userName(c.created_by))}`)}${box('Completed at', c.completed_at ? esc(fmtDateTime(c.completed_at)) : '<br>')}</div>
      ${c.job_type || c.complaint_type ? `<div class="note">${c.complaint_type ? `<b>Complaint type:</b> ${esc(c.complaint_type)}` : ''}${c.job_type ? ` &nbsp; <b>Job type:</b> ${esc(c.job_type)}` : ''}</div>` : ''}
      ${c.remarks ? `<div class="note"><b>${F() ? 'Work / facility' : 'Remarks'}:</b> ${esc(c.remarks)}</div>` : ''}${homeNote}
      ${table}
      <table><thead><tr><th style="width:30%">Employee</th><th>Start</th><th>End</th><th class="num">Hours</th></tr></thead><tbody>
        ${live.map((m) => `<tr><td>${esc(employeeById(m.employee_id)?.name)}</td><td>${esc(fmtDateTime(m.start_ts))}</td><td>${esc(fmtDateTime(m.end_ts))}</td><td class="num">${fmtDuration(new Date(m.end_ts) - new Date(m.start_ts))}</td></tr>`).join('')}${blank(Math.max(3, 6 - live.length), 4)}</tbody></table>
      ${petty.length ? `<table><thead><tr><th>Petty cash</th><th class="num">Amount</th></tr></thead><tbody>${petty.map((x) => `<tr><td>${esc(x.description)}</td><td class="num">${fmtMoney(x.amount)}</td></tr>`).join('')}<tr><td><b>Total</b></td><td class="num"><b>${fmtMoney(petty.reduce((a, x) => a + Number(x.amount), 0))}</b></td></tr></tbody></table>` : ''}
      <div class="sig"><div>Mechanic</div><div>Supervisor</div><div>${esc(mgrTitle(c.workshop_id))}</div><div></div></div>${docFooter(S.profile.full_name)}`;
  return html;
}

export async function detail(ctx) {
  const id = ctx.params.id; const root = h('div'); const view = { el: root, isForm: false };
  let c, vehicles = [], spares = [], manhours = [], reqs = [], reqDcs = []; let canEdit = false; let lockMsg = null;
  let remarksEl = null; const F = () => c.card_type !== 'consumable'; const SP = () => c.card_type === 'spare'; const nm = () => NAME(c.card_type);
  const spItem = { product: null, qty: '', result: null }; let dmgBal = [];

  async function load() {
    c = await run(sb.from('consumable_jcs').select('*').eq('id', id).maybeSingle()); if (!c) throw new Error('Job card not found or no access.');
    if (c.card_type === 'spare' && c.status === 'draft') dmgBal = await run(sb.from('damaged_stock').select('*').eq('workshop_id', c.workshop_id).gt('qty', 0));
    if (c.card_type === 'spare' && c.status !== 'draft') { reqs = await run(sb.from('mrfs').select('*').eq('cjc_id', id).order('created_at')); reqDcs = reqs.length ? await run(sb.from('delivery_challans').select('*').eq('cjc_id', id).neq('status', 'draft').order('created_at')) : []; }
    [vehicles, spares, manhours] = await Promise.all([run(sb.from('cjc_vehicles').select('*').eq('cjc_id', id).order('created_at')), run(sb.from('cjc_spares').select('*').eq('cjc_id', id).order('created_at')), run(sb.from('cjc_manhours').select('*').eq('cjc_id', id).order('start_ts'))]);
  }
  const editable = () => isWs() && isMyWs(c.workshop_id) && ['draft', 'open'].includes(c.status);
  async function acquire() { canEdit = false; lockMsg = null; if (!editable()) return; const r = await lockDoc('cjc', id); if (r.ok) canEdit = true; else lockMsg = `${r.holder} is editing this card right now. You can view it, but not change it.`; }
  async function reloadAll() { const had = canEdit; await load(); await acquire(); if (had && !canEdit) await unlockDoc('cjc', id); draw(); }

  function draw() {
    root.replaceChildren(); view.isForm = canEdit; ctx.setTitle(c.cjc_no || `New ${nm().toLowerCase()}`, wsName(c.workshop_id));
    const steps = ['draft', 'open', 'completed', 'finalized']; const labels = ['Draft', 'Open', 'Awaiting approval', 'Finalized']; const at = steps.indexOf(c.status);
    const stepper = h('div', { class: 'stepper' }, steps.flatMap((s, i) => [h('div', { class: `step ${i < at ? 'done' : i === at ? 'now' : ''}` }, h('span', { class: 'c' }, i < at ? '✓' : i + 1), labels[i]), i < steps.length - 1 ? h('span', { class: 'step-sep' }) : null]));
    const remarks = textarea({ value: c.remarks || '', disabled: !canEdit, rows: 2, placeholder: SP() ? 'What refurbishing work will be done - required' : F() ? 'What was done / which facility (e.g. workshop compressor servicing) - required' : 'Optional remarks (e.g. weekly top-up of engine oil and grease)' });
    remarksEl = remarks;
    remarks.addEventListener('change', act(async () => { await rpc('cjc_set_remarks', { p_id: id, p_remarks: remarks.value }); c.remarks = remarks.value.trim() || null; }));

    const actions = [btn('Print', { cls: 'sm', icon: 'printer', onClick: act(doPrint) })];
    if (canEdit && c.status === 'draft') actions.push(btn('Delete draft', { cls: 'danger ghost sm', icon: 'trash', onClick: act(delDraft) }), btn(`Create ${nm().toLowerCase()}`, { cls: 'primary', icon: 'check', onClick: act(doOpen) }));
    if (canEdit && c.status === 'open' && SP()) actions.push(btn('Cancel card', { cls: 'danger ghost sm', icon: 'trash', onClick: act(doCancelSpare) }));
    if (canEdit && c.status === 'open') actions.push(btn('Complete', { cls: 'success', icon: 'checkCircle', onClick: act(doComplete) }));
    if (c.status === 'completed' && isManager() && isMyWs(c.workshop_id)) actions.push(btn('Send back', { cls: 'sm', icon: 'undo', onClick: act(doSendBack) }), btn('Approve & finalize', { cls: 'success', icon: 'shield', onClick: act(doFinalize) }));
    if (c.status === 'finalized' && isAdmin()) actions.push(btn('Reverse finalization', { cls: 'danger ghost sm', icon: 'undo', onClick: act(doReverse) }));

    root.append(
      h('div', { class: 'page-head' }, h('div', null, h('div', { class: 'row' }, h('h1', null, c.cjc_no || `New ${nm().toLowerCase()}`), statusBadge('jc', c.status), badge(SP() ? 'Spare' : F() ? 'Facility' : 'Consumable', SP() ? 'warn' : F() ? 'info' : 'teal', true)), h('p', null, F() ? wsName(c.workshop_id) : `${wsName(c.workshop_id)} · ${vehicles.length} vehicle(s)`)), h('div', { class: 'actions' }, actions)),
      isWs() && !isMyWs(c.workshop_id) ? h('div', { class: 'mb' }, banner('info', `View only - raised by ${wsName(c.workshop_id)} for vehicle(s) whose home workshop is yours. You cannot change it.`, 'eye')) : null,
      lockMsg ? h('div', { class: 'mb' }, banner('warn', h('span', null, lockMsg, ' ', h('a', { href: '#', onClick: (e) => { e.preventDefault(); reloadAll(); } }, 'Try again')))) : null,
      c.id && c.status !== 'draft' ? sendBackNotes('consumable', c.id, c.status) : null,
      c.status === 'completed' ? h('div', { class: 'mb' }, banner('warn', isManager() ? 'Waiting for your approval. Once finalized it cannot be modified.' : 'Completed - waiting for the workshop manager to approve.')) : null,
      c.status === 'finalized' ? h('div', { class: 'mb' }, banner('ok', `Finalized on ${fmtDateTime(c.finalized_at)} by ${userName(c.finalized_by)}. This record is locked.`, 'lock')) : null,
      h('div', { class: 'card mb' }, h('div', { class: 'card-body' }, stepper)),
      card({ title: 'Details', cls: 'mb', body: h('div', { class: 'col' }, headFields(), field(SP() ? 'Refurbishing work' : F() ? 'Work description / facility' : 'Remarks', remarks, F() ? { required: true } : undefined), c.status !== 'draft' ? kv([['Created by', userName(c.created_by)], ['Created on', fmtDateTime(c.opened_at)], c.completed_at ? ['Completed at', fmtDateTime(c.completed_at)] : null]) : h('div', { class: 'small muted' }, F() ? 'Describe the work, then press "Create ' + (SP() ? 'spare' : 'facility') + ' job card". Materials and man-hours are added after that.' : 'The card number and date are given when you press "Create consumable job card". Add the vehicles first; spares and man-hours are added after that.')) }),
      SP() ? spareItemCard() : null,
      SP() && c.status !== 'draft' ? storeRequestsCard() : null,
      F() ? materialsCard() : vehiclesCard());
    if (c.status !== 'draft') root.append(manhoursCard());
    const wsOwn = !isViewer() && isWs() && isMyWs(c.workshop_id);
    if (c.status !== 'draft') root.append(pettyCashCard({ kind: 'consumable', cardId: c.id, status: c.status, canAdd: wsOwn }));
    root.append(attachmentsCard({ kind: 'consumable', cardId: c.id, workshopId: c.workshop_id, status: c.status, canAdd: wsOwn }));
  }

  /* ----- BOV / RC Bin common card: job type + complaint type ----- */
  function headFields() {
    const mod = wsModule(c.workshop_id);
    if (mod === 'workshop' || c.card_type !== 'consumable') return null;
    const make = (cat, val, ph) => selectBox({ options: [...new Set([...dropdown(cat, true, mod), ...(val ? [val] : [])])].map((v) => ({ value: v, label: v })), value: val, placeholder: ph, clearable: true, disabled: !canEdit, onChange: () => save() });
    const jt = make('job_type', c.job_type, 'Select job type'); const ct = make('complaint_type', c.complaint_type, 'Select complaint type');
    const save = act(async () => { await rpc('cjc_set_head', { p_id: id, p_job_type: jt.getValue(), p_complaint_type: ct.getValue() }); c.job_type = jt.getValue(); c.complaint_type = ct.getValue(); });
    return h('div', { class: 'form-grid' }, field('Job type', jt), field('Complaint type', ct, { required: modRule(c.workshop_id, 'complaint_type') }));
  }

  /* ----- vehicles + spares ----- */
  function vehiclesCard() {
    const total = spares.reduce((a, s) => a + Number(s.amount), 0);
    return card({ title: h('div', { class: 'row' }, h('h3', null, `${({ bov: 'Vehicles / assets', rcbin: 'Assets' })[wsModule(c.workshop_id)] || 'Vehicles'} & consumables`), c.status !== 'draft' ? badge(`Spares ${fmtMoney(total)}`, 'teal', true) : null), cls: 'mb',
      actions: canEdit ? [btn(`Add ${unitWord(c.workshop_id)}`, { cls: 'sm primary', icon: 'plus', onClick: act(addVehicle) })] : null,
      body: !vehicles.length ? emptyState({ icon: 'truck', title: `No ${unitWord(c.workshop_id)} yet`, text: canEdit ? `Press "Add ${unitWord(c.workshop_id)}" to start.` : '' }) :
        h('div', { class: 'col' }, vehicles.map((cv) => vehicleBlock(cv))) });
  }
  function spareTable(ss, emptyText) {
    const rows = ss.map((s) => {
      const p = productById(s.product_id);
      let qtyCell;
      if (canEdit && c.status === 'open' && !s.locked) {
        const i = inp({ type: 'number', min: '0', step: p?.allow_decimal ? 'any' : '1', value: s.qty, style: { width: '100px', textAlign: 'right' }, title: 'Change the quantity actually used - the rest returns to workshop stock' });
        i.addEventListener('change', act(async () => {
          const q = num(i.value, -1); if (q < 0) { i.value = s.qty; throw new Error('Enter zero or more'); } if (q === Number(s.qty)) return;
          try { const d = Number(await rpc('cjc_set_spare_qty', { p_spare: s.id, p_qty: q })); toast(d < 0 ? `${fmtNum(-d)} ${p.base_uom} returned to workshop stock` : `${fmtNum(d)} ${p.base_uom} more taken from workshop stock`); await reloadAll(); } catch (e) { i.value = s.qty; throw e; }
        }));
        qtyCell = h('div', { class: 'row nowrap', style: { justifyContent: 'flex-end' } }, i, h('span', { class: 'small muted' }, p?.base_uom || ''));
      } else qtyCell = fmtQty(p, s.qty);
      return h('tr', null, h('td', null, h('div', { class: 'cell-main' }, p?.description || '?'), h('div', { class: 'cell-sub mono' }, p?.item_code || '')), h('td', { class: 'num' }, qtyCell), h('td', { class: 'num' }, fmtMoney(s.amount)), h('td', null, wtCell('consumable', s, canEdit && c.status === 'open', reloadAll)), h('td', null, s.note || ''));
    });
    return rows.length ? h('table', { class: 'dt' }, h('thead', null, h('tr', null, h('th', null, 'Spare'), h('th', { class: 'num' }, 'Consumed'), h('th', { class: 'num' }, 'Value'), h('th', null, 'Work type'), h('th', null, 'Note'))), h('tbody', null, rows)) : h('div', { class: 'small muted', style: { padding: '12px 18px' } }, emptyText);
  }
  function vehicleBlock(cv) {
    const v = vehicleById(cv.vehicle_id); const a = assetById(cv.asset_id); const name = unitLabel(cv) || '?'; const ss = spares.filter((s) => s.cjc_vehicle_id === cv.id);
    return h('div', { class: 'card', style: { boxShadow: 'none' } },
      h('div', { class: 'card-head' }, h('div', null, h('div', { class: 'bold' }, name), h('div', { class: 'small muted' }, [v?.fleet_no, v?.make, v?.model, a?.asset_type].filter(Boolean).join(' · '))),
        h('div', { class: 'row' }, canEdit && c.status === 'open' ? btn('Add spare', { cls: 'sm', icon: 'plus', onClick: () => addSpare(cv) }) : null,
          canEdit ? iconBtn('trash', 'Remove line', act(async () => { if (!(await confirmBox({ title: `Remove ${name}?`, message: 'Only possible when no spares are consumed on it.', tone: 'danger', confirmText: 'Remove' }))) return; await rpc('cjc_remove_vehicle', { p_cjc_vehicle: cv.id }); await reloadAll(); })) : null)),
      h('div', { class: 'card-body', style: { padding: 0 } }, spareTable(ss, c.status === 'draft' ? 'Spares can be added after the card is created.' : 'No spares consumed on this vehicle yet.')));
  }
  /* ----- spare card: the damaged item that is being refurbished ----- */
  function spareItemCard() {
    const dp = productById(c.sp_product_id);
    if (c.status !== 'draft') {
      return card({ title: 'Item being refurbished', cls: 'mb', body: kv([['Damaged item taken', `${dp?.item_code || '?'} · ${dp?.description || ''}`], ['Quantity', fmtQty(dp, c.sp_qty)], ['Refurbished item added to workshop stock', `Same item - ${dp?.item_code || '?'} · ${dp?.description || ''}`],
        c.sp_value != null ? ['Value of refurbished stock', `${fmtMoney(c.sp_value)}  (${fmtMoney(Number(c.sp_value) / Number(c.sp_qty))} per ${dp?.base_uom || 'unit'})`] : null]) });
    }
    const opts = dmgBal.map((b) => { const p = productById(b.product_id); return { value: b.product_id, label: `${p?.item_code} · ${p?.description}`, sub: `Damaged stock: ${fmtQty(p, b.qty)}` }; });
    spItem.product = spItem.product || c.sp_product_id; spItem.qty = spItem.qty || c.sp_qty || '';
    const pick = selectBox({ options: opts, value: spItem.product, placeholder: 'Select a damaged item', disabled: !canEdit, onChange: (v) => { spItem.product = v; } });
    const qty = inp({ type: 'number', min: '0', step: 'any', value: spItem.qty, disabled: !canEdit, placeholder: 'Quantity' }); qty.oninput = () => { spItem.qty = qty.value; };
    return card({ title: 'Item being refurbished', cls: 'mb', body: h('div', { class: 'col' }, !opts.length && canEdit ? banner('warn', 'Your workshop has no damaged stock. Damaged items appear automatically when a spare is fitted on a job card.') : null,
      field('Damaged item', pick, { required: true, hint: 'Taken from your Damaged Products stock when the card is created. After refurbishing, the same item is added back to workshop stock; its value = materials used on this card (and petty cash if the administrator switched that on in Settings).' }), field('Quantity to refurbish', qty, { required: true })) });
  }
  const osLabel = (m) => (m.status === 'draft' ? ['Draft', 'muted'] : m.status === 'returned' ? ['Rejected by store - correct and re-send', 'warn'] : m.status === 'closed' ? ['Closed', 'purple'] : m.os_state === 'accepted' ? ['Accepted by store', 'ok'] : ['Waiting for store', 'info']);
  const dcLabel = (d) => ({ issued: 'Awaiting your accept / reject', acknowledged: 'Accepted - consumed', reversed: 'Reversed' }[d.status] || d.status);
  function storeRequestsCard() {
    const rows = reqs.filter((m) => m.status !== 'draft' || isWs());
    return card({ title: 'Requests to stores', cls: 'mb',
      actions: canEdit && c.status === 'open' ? [btn('Raise request to store', { cls: 'sm primary', icon: 'send', onClick: act(async () => { const r = await run(sb.from('mrfs').insert({ cjc_id: id, mrf_type: 'outsourcing' }).select('id').single()); navigate(`/mrfs/${r.id}`); }) })] : null,
      body: !rows.length ? emptyState({ icon: 'truck', title: 'No store requests', text: 'Describe the materials you need from the store. Once the store accepts, it sends them with delivery challans; you accept or reject each delivery and the accepted materials are added to this card.' }) :
        h('div', { class: 'col' }, rows.map((m) => {
          const [lb, tone] = osLabel(m); const mdcs = reqDcs.filter((d) => d.mrf_id === m.id);
          return h('div', { class: 'card', style: { boxShadow: 'none' } }, h('div', { class: 'card-body col' },
            h('div', { class: 'row between' }, h('div', null, h('a', { class: 'bold mono', href: `#/mrfs/${m.id}` }, m.mrf_no || 'Draft request'), h('div', { class: 'small muted' }, `${storeName(m.store_id)}${m.sent_at ? ' · ' + fmtDateTime(m.sent_at) : ''}`)), badge(lb, tone, true)),
            m.remarks ? h('div', { class: 'small' }, m.remarks) : null,
            mdcs.length ? h('div', { class: 'row', style: { flexWrap: 'wrap' } }, mdcs.map((d) => h('a', { href: `#/receipts/${d.id}`, class: `badge b-${d.status === 'issued' ? 'warn' : d.status === 'acknowledged' ? 'ok' : 'muted'} plain` }, `${d.dc_no} · ${dcLabel(d)}`))) : null));
        })) });
  }
  async function doCancelSpare() { const r = await promptBox({ title: 'Cancel this spare job card', message: 'The damaged quantity goes back to damaged stock. Only possible when no man-hours, materials or petty cash are recorded.', label: 'Reason', tone: 'danger', confirmText: 'Cancel card' }); if (!r) return; canEdit = false; await rpc('sjc_cancel', { p_id: id, p_reason: r }); toast('Spare job card cancelled', 'warn'); navigate('/sjc'); }

  /* ----- facility card: materials straight from workshop stock ----- */
  function materialsCard() {
    const total = spares.reduce((a, s) => a + Number(s.amount), 0);
    return card({ title: h('div', { class: 'row' }, h('h3', null, 'Materials consumed'), c.status !== 'draft' ? badge(`Value ${fmtMoney(total)}`, 'teal', true) : null), cls: 'mb', flush: true,
      actions: canEdit && c.status === 'open' ? [btn('Add material', { cls: 'sm primary', icon: 'plus', onClick: () => addSpare(null) })] : null,
      body: spareTable(spares, c.status === 'draft' ? 'Materials can be added after the card is created.' : 'No materials consumed yet.') });
  }

  async function addVehicle() {
    const mod = wsModule(c.workshop_id);
    const vOpts = S.vehicles.filter((v) => v.active && (v.module || 'workshop') === mod && (mod !== 'workshop' || !vehicles.some((x) => x.vehicle_id === v.id))).map((v) => ({ value: v.id, label: v.reg_no, sub: [v.fleet_no, v.make, v.model].filter(Boolean).join(' · ') }));
    const aOpts = mod === 'workshop' ? [] : assetOptions(mod);
    if (!(mod === 'rcbin' ? aOpts.length : vOpts.length || aOpts.length)) throw new Error(`No more ${unitWord(c.workshop_id)}s to add.`);
    const sel = mod === 'rcbin' ? null : selectBox({ options: vOpts, placeholder: 'Search vehicle by registration / fleet no...' });
    const asset = mod === 'workshop' ? null : selectBox({ options: aOpts, placeholder: 'Search asset ID...' });
    const m = modal({ title: `Add ${unitWord(c.workshop_id)}`, content: h('div', { class: 'col' },
      mod === 'bov' ? h('div', { class: 'small muted' }, 'Choose a vehicle, an asset, or both.') : null,
      sel ? field('Vehicle', sel, { required: mod === 'workshop' }) : null, asset ? field('Asset ID', asset, { required: mod === 'rcbin' }) : null),
    foot: [btn('Cancel', { cls: '', onClick: () => m.close() }), btn('Add', { cls: 'primary', onClick: act(async () => {
      const v = sel?.getValue() || null; const a = asset?.getValue() || null;
      if (!v && !a) throw new Error(`Select a ${unitWord(c.workshop_id)}`);
      if (mod === 'workshop') await rpc('cjc_add_vehicle', { p_id: id, p_vehicle: v }); else await rpc('cjc_add_unit', { p_id: id, p_vehicle: v, p_asset: a });
      m.close(); await reloadAll();
    }) })] });
  }

  async function addSpare(cv) {
    const ok = SP() ? null : allowedTypes(c.card_type); if (ok && !ok.size) throw new Error(`No spare type is enabled for ${nm().toLowerCase()}s. Ask the admin to tick the spare types in Admin > Dropdown Lists (column "${F() ? 'Facility' : 'Consumable'}").`);
    const bal = await run(sb.from('stock_balances').select('*').eq('location_type', 'workshop').eq('location_id', c.workshop_id).gt('qty', 0));
    const avail = new Map(bal.map((b) => [b.product_id, Number(b.qty)]));
    const prods = bal.map((b) => productById(b.product_id)).filter((p) => p && (!ok || ok.has(p.spare_type)));
    if (!prods.length) throw new Error(`Your workshop stock has no items allowed for a ${nm().toLowerCase()}. Raise a Facility MRF to stock them.`);
    const prod = selectBox({ options: prods.map((p) => ({ value: p.id, label: `${p.item_code} · ${p.description}`, sub: `${p.spare_type} · Available: ${fmtQty(p, avail.get(p.id))}` })), placeholder: 'Select item from workshop stock', onChange: upd });
    const qty = inp({ type: 'number', min: '0', step: 'any', placeholder: 'Quantity' }); const note = inp({ placeholder: 'Optional note' }); const wt = wtPicker(); const unit = h('span', { class: 'muted' }); const info = h('div', { class: 'small muted' });
    function upd() { const p = productById(prod.getValue()); unit.textContent = p ? p.base_uom : ''; qty.step = p?.allow_decimal ? 'any' : '1'; info.textContent = p ? `Available ${fmtQty(p, avail.get(p.id))}${p.allow_decimal ? ' · decimals allowed' : ' · whole numbers only'}` : ''; }
    const m = modal({ title: F() ? 'Add material' : `Consumable for ${unitLabel(cv)}`, content: h('div', { class: 'col' }, field('Spare', prod, { required: true, hint: `Only spare types enabled for ${nm().toLowerCase()}s are listed.` }), field('Quantity consumed', h('div', { class: 'row nowrap' }, qty, unit), { required: true }), info, field('Work type', wt, { required: wtM0(), hint: wtHint() }), field('Note', note)),
      foot: [btn('Cancel', { cls: '', onClick: () => m.close() }), btn('Add', { cls: 'primary', onClick: act(async () => {
        const p = productById(prod.getValue()); if (!p) throw new Error('Select a spare'); const q = num(qty.value); if (!(q > 0)) throw new Error('Enter a quantity greater than zero');
        if (q > avail.get(p.id)) throw new Error(`Only ${fmtQty(p, avail.get(p.id))} available in your workshop stock`);
        wtCheck(wt); let nid; if (SP()) nid = await rpc('sjc_add_spare', { p_id: id, p_product: p.id, p_qty: q, p_note: note.value.trim() || null }); else if (F()) nid = await rpc('fjc_add_spare', { p_id: id, p_product: p.id, p_qty: q, p_note: note.value.trim() || null }); else nid = await rpc('cjc_add_spare', { p_cjc_vehicle: cv.id, p_product: p.id, p_qty: q, p_note: note.value.trim() || null });
        try { await wtSave('consumable', nid, wt); } catch (e) { toast(e.message || 'Work type not saved - set it in the table', 'warn'); }
        toast(F() ? 'Material added' : 'Spare added'); m.close(); await reloadAll();
      }) })] });
  }

  /* ----- man-hours (multi-select) ----- */
  function manhoursCard() {
    const live = manhours.filter((m) => !m.voided); const total = live.reduce((a, m) => a + (new Date(m.end_ts) - new Date(m.start_ts)), 0);
    const t = dataTable({ exportName: 'cjc-manhours', hideToolbar: true, hideFooter: true, autoHeight: true, pageSize: 200, stack: true, rows: manhours, rowClass: (r) => (r.voided ? 'row-muted' : ''),
      columns: [
        { key: 'emp', label: 'Employee', value: (r) => employeeById(r.employee_id)?.name, render: (r) => h('div', null, h('div', { class: 'cell-main' }, employeeById(r.employee_id)?.name || '?'), h('div', { class: 'cell-sub' }, employeeById(r.employee_id)?.designation || '')) },
        { key: 'start_ts', label: 'Start', render: (r) => fmtDateTime(r.start_ts) }, { key: 'end_ts', label: 'End', render: (r) => fmtDateTime(r.end_ts) },
        { key: 'dur', label: 'Duration', value: (r) => new Date(r.end_ts) - new Date(r.start_ts), render: (r) => fmtDuration(new Date(r.end_ts) - new Date(r.start_ts)) },
        { key: 'x', label: '', sortable: false, render: (r) => (r.voided ? badge('Voided', 'danger', true) : canEdit && c.status === 'open' ? h('div', { class: 'actions' }, iconBtn('trash', 'Delete entry', act(() => delMh(r.id)))) : null) }],
      empty: { icon: 'clock', title: 'No man-hours booked', text: F() ? 'Add the employees who worked on this job.' : 'Add the employees who worked on these vehicles.' } });
    return card({ title: h('div', { class: 'row' }, h('h3', null, 'Man hours'), badge(`Total ${fmtDuration(total)}`, 'info', true)), cls: 'mb', flush: true,
      actions: canEdit && c.status === 'open' ? [btn('Add man hours', { cls: 'sm primary', icon: 'plus', onClick: addManhours })] : null, body: t.el });
  }
  async function delMh(mid) { if (!(await confirmBox({ title: 'Delete this man-hour entry?', message: 'It is removed completely. The audit log keeps a record of who deleted it.', tone: 'danger', confirmText: 'Delete' }))) return; await rpc('cjc_delete_manhour', { p_id: mid }); toast('Entry deleted', 'warn'); await reloadAll(); }

  async function addManhours() {
    const emps = S.employees.filter((e) => e.workshop_id === c.workshop_id && e.active);
    if (!emps.length) throw new Error('No active employees in this workshop. Ask the admin to add employees.');
    const picked = new Set(); const q = inp({ placeholder: 'Search employee...' }); const list = h('div', { style: { maxHeight: '240px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: '8px' } }); const cnt = h('span', { class: 'badge b-info plain' }, '0 selected');
    const drawList = () => {
      const f = q.value.trim().toLowerCase(); const shown = emps.filter((e) => !f || `${e.name} ${e.emp_code} ${e.designation || ''}`.toLowerCase().includes(f));
      list.replaceChildren(...shown.map((e) => { const cb = h('input', { type: 'checkbox' }); cb.checked = picked.has(e.id); cb.onchange = () => { cb.checked ? picked.add(e.id) : picked.delete(e.id); cnt.textContent = `${picked.size} selected`; };
        return h('label', { class: 'row nowrap', style: { padding: '8px 12px', cursor: 'pointer', borderBottom: '1px solid var(--border)', gap: '10px' } }, cb, h('div', null, h('div', { class: 'bold' }, e.name), h('div', { class: 'small muted' }, `${e.emp_code}${e.designation ? ' · ' + e.designation : ''}`))); }));
      if (!shown.length) list.appendChild(h('div', { class: 'small muted', style: { padding: '12px' } }, 'No match'));
    };
    q.oninput = drawList; drawList();
    const now = new Date(); const s = inp({ type: 'datetime-local', value: toLocalInput(new Date(now - 3600000)) }); const e = inp({ type: 'datetime-local', value: toLocalInput(now) });
    const dur = h('div', { class: 'small muted' }); const upd = () => { const d = new Date(e.value) - new Date(s.value); dur.textContent = d >= 0 ? `Duration each: ${fmtDuration(d)}` : 'End must be after start'; }; s.oninput = e.oninput = upd; upd();
    const all = btn('Select all shown', { cls: 'sm', onClick: () => { const f = q.value.trim().toLowerCase(); emps.filter((x) => !f || `${x.name} ${x.emp_code} ${x.designation || ''}`.toLowerCase().includes(f)).forEach((x) => picked.add(x.id)); cnt.textContent = `${picked.size} selected`; drawList(); } });
    const none = btn('Clear', { cls: 'sm ghost', onClick: () => { picked.clear(); cnt.textContent = '0 selected'; drawList(); } });
    const m = modal({ title: 'Add man hours', content: h('div', { class: 'col' }, banner('info', 'Tick one or many employees and enter one start / end time. Each employee is saved as a separate entry.'),
      field('Employees', h('div', { class: 'col', style: { gap: '8px' } }, q, h('div', { class: 'row' }, all, none, h('div', { class: 'grow' }), cnt), list), { required: true }),
      h('div', { class: 'form-grid' }, field('Start', s, { required: true }), field('End', e, { required: true })), dur),
    foot: [btn('Cancel', { cls: '', onClick: () => m.close() }), btn('Save', { cls: 'primary', onClick: act(async () => {
      if (!picked.size) throw new Error('Select at least one employee');
      if (!s.value || !e.value || new Date(e.value) < new Date(s.value)) throw new Error('End time must be after the start time');
      if (new Date(e.value) > Date.now() + 300000) throw new Error('End time cannot be in the future');
      const n = await rpc('cjc_add_manhours', { p_id: id, p_employees: [...picked], p_start: fromLocalInput(s.value), p_end: fromLocalInput(e.value) });
      toast(`${n} man-hour entr${n === 1 ? 'y' : 'ies'} added`); m.close(); await reloadAll();
    }) })] });
  }

  /* ----- workflow ----- */
  async function doOpen() { const rv = (remarksEl?.value || '').trim(); if (rv !== (c.remarks || '')) { await rpc('cjc_set_remarks', { p_id: id, p_remarks: rv }); c.remarks = rv || null; } if (SP()) { if (!rv) throw new Error('Describe the refurbishing work first'); const pq = num(spItem.qty); if (!spItem.product || !(pq > 0)) throw new Error('Choose the damaged item and the quantity to refurbish'); await rpc('sjc_set_item', { p_id: id, p_product: spItem.product, p_qty: pq, p_result: null }); } else if (F()) { if (!rv) throw new Error('Describe the work / facility first'); } else if (!vehicles.length) throw new Error('Add at least one vehicle first'); const no = await rpc('cjc_open', { p_id: id }); toast(`${nm()} ${no} created`); replacePath(`${BASE(c.card_type)}/${id}`); await reloadAll(); }
  async function delDraft() { if (!(await confirmBox({ title: 'Delete this draft?', message: 'The draft will be removed permanently.', tone: 'danger', confirmText: 'Delete draft' }))) return; canEdit = false; await rpc('cjc_discard', { p_id: id }); toast('Draft deleted'); navigate(BASE(c.card_type)); }
  async function doComplete() {
    if (modRule(c.workshop_id, 'manhours') && !manhours.some((m) => !m.voided)) throw new Error('Add at least one man-hour entry before completing');
    const lastEnd = manhours.filter((x) => !x.voided).reduce((a, x) => (new Date(x.end_ts) > a ? new Date(x.end_ts) : a), new Date(0));
    const ts = inp({ type: 'datetime-local', value: toLocalInput(new Date()), max: toLocalInput(new Date()), min: toLocalInput(lastEnd) });
    const m = modal({ title: `Complete ${nm().toLowerCase()}`, content: h('div', { class: 'col' }, banner('info', 'Completion sends the card to your workshop manager for approval.'), field('Completion date & time', ts, { required: true, hint: `Not in the future, and not earlier than the last man-hour end (${fmtDateTime(lastEnd)}).` })),
      foot: [btn('Cancel', { cls: '', onClick: () => m.close() }), btn('Mark as complete', { cls: 'success', onClick: act(async () => {
        if (!ts.value) throw new Error('Enter the completion time'); if (new Date(ts.value) > new Date(Date.now() + 60000)) throw new Error('Completion time cannot be in the future'); if (new Date(ts.value) < lastEnd) throw new Error(`Completion time cannot be earlier than the last man-hour end (${fmtDateTime(lastEnd)})`);
        await rpc('cjc_complete', { p_id: id, p_completed_at: fromLocalInput(ts.value) }); toast('Completed - sent for approval'); m.close(); await reloadAll();
      }) })] });
  }
  async function doFinalize() { if (!(await confirmBox({ title: 'Approve & finalize?', message: 'After finalizing, the card is locked. Later corrections must be reversed step by step.', confirmText: 'Finalize', tone: 'success' }))) return; await rpc('cjc_finalize', { p_id: id }); toast('Finalized'); await reloadAll(); }
  async function doSendBack() { const r = await promptBox({ title: 'Send back for correction', label: 'What needs to be corrected?', confirmText: 'Send back' }); if (!r) return; await rpc('cjc_send_back', { p_id: id, p_reason: r }); toast('Sent back to the workshop', 'warn'); await reloadAll(); }
  async function doReverse() { const r = await promptBox({ title: 'Reverse finalization', message: 'Returns to "Awaiting approval". The reason is written to the audit log.', label: 'Reason', tone: 'danger', confirmText: 'Reverse' }); if (!r) return; await rpc('cjc_reverse_finalize', { p_id: id, p_reason: r }); toast('Finalization reversed', 'warn'); await reloadAll(); }

  async function doPrint() {
    if (!F() && !vehicles.length) throw new Error(`Add at least one ${unitWord(c.workshop_id)} before printing.`);
    const { data: petty } = await sb.from('petty_cash').select('*').eq('card_kind', 'consumable').eq('card_id', c.id).order('created_at');
    printPreview(c.cjc_no || nm(), cjcPrintHtml(c, vehicles, spares, manhours, petty || []));
  }

  await load(); await acquire(); draw();
  view.destroy = async () => {
    if (canEdit) {
      try { if (c.status === 'draft' && (F() || !vehicles.length) && !(c.remarks || '').trim() && (F() || !vehicles.length)) await rpc('cjc_discard', { p_id: id }); } catch { /* ignore */ }
      await unlockDoc('cjc', id);
    }
  };
  view.refresh = async () => { if (canEdit || document.querySelector('.overlay')) return; await load(); draw(); };
  return view;
}
