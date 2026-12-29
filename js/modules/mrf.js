// Material Request Forms: workshop list/form + store inbox/detail
import { setting, sb, S, run, rpc, fetchAll, isAdmin, isWs, isManager, isStore, myWorkshopId, myStoreId, wsById, wsName, storeById, storeName, productById, vehicleById, userName, storeOptions, companyOptions, companyById, companyName, lockDoc, unlockDoc, seesAll, eqCol, myWorkshopIds, myStoreIds, pgArr, isMyWs, isMyStore, mgrTitle, assetById, unitLabel } from '../core/api.js';
import { h, icon, pageHead, card, btn, iconBtn, modal, field, inp, textarea, act, toast, statusBadge, badge, confirmBox, promptBox, banner, kv, tabsBar, emptyState } from '../core/ui.js';
import { selectBox, strOpts } from '../core/select.js';
import { dataTable } from '../core/table.js';
import { rangeBar, searchIds, orderBy, sortOf, countOf, MIN_SEARCH } from '../core/paged.js';
import { navigate } from '../core/router.js';
import { autosaver } from '../core/autosave.js';
import { printPreview, docHeader, docFooter, box } from '../core/print.js';
import { fmtDateTime, fmtNum, num, esc } from '../core/format.js';
import { whBlocks, storeButtons, workshopButtons, whTags } from './mrfwh.js';

const embed = '*, job_cards(jc_no,vehicle_id,asset_id,status), consumable_jcs(cjc_no), mrf_lines(count), delivery_challans(count), dcl:delivery_challans(status)';
// Unattended = sent to the store and not a single challan issued yet (drafts do not count)
const unattended = (r) => r.status === 'sent' && !(r.dcl || []).some((d) => d.status !== 'draft');
const waitDays = (r) => (r.sent_at ? Math.max(0, Math.floor((Date.now() - new Date(r.sent_at)) / 86400000)) : '');
const cnt = (x) => (x && x[0] ? x[0].count : 0);
const isFac = (r) => r.mrf_type === 'facility';
const isComb = (r) => r.mrf_type === 'combined';
const combOn = () => { const v = setting('combined_mrf_enabled', false); return v === true || v === 'true'; };
const jcNo = (r) => (isFac(r) ? 'Facility (workshop stock)' : isComb(r) ? 'Combined (many job cards)' : r.job_cards?.jc_no || r.consumable_jcs?.cjc_no || '—');
const reg = (r) => unitLabel(r.job_cards) || '—';


// One page of MRFs (shared by the workshop list and the store inbox). The database does the searching/filtering/sorting.
async function fetchMrfPage({ tab, dated, rb, q, sort, filters, from, to, ws, st, inbox }) {
  const t = (q || '').trim();
  let rows;
  if (tab === 'home' || tab === 'unattended') {
    const r = rb.range();
    let qy = tab === 'home' ? sb.rpc('mrf_home_list', { p_from: r?.from || null, p_to: r?.to || null, p_q: t.length >= MIN_SEARCH ? t : null })
      : sb.rpc('mrf_unattended_list', { p_workshops: pgArr(ws), p_workshop: ws ? null : (filters.workshop_id || null), p_stores: pgArr(st), p_store: st ? null : (filters.store_id || null) });
    if (tab === 'home' && filters.workshop_id) qy = eqCol(qy, 'workshop_id', filters.workshop_id);
    if (tab === 'unattended' && t.length >= MIN_SEARCH) { const ids = await searchIds('mrf', t); if (!ids || !ids.length) return []; qy = qy.in('id', ids); }
    const base = await run(orderBy(qy, sort, tab === 'unattended' || inbox ? 'sent_at' : 'created_at').range(from, to));
    if (!base.length) return [];
    const emb = await run(sb.from('mrfs').select(embed).in('id', base.map((x) => x.id))); const m = new Map(emb.map((x) => [x.id, x]));
    return base.map((x) => m.get(x.id) || x);
  }
  let qy = sb.from('mrfs').select(embed);
  if (ws) qy = eqCol(qy, 'workshop_id', ws); else if (filters.workshop_id) qy = eqCol(qy, 'workshop_id', filters.workshop_id);
  if (st) qy = eqCol(qy, 'store_id', st); else if (filters.store_id) qy = eqCol(qy, 'store_id', filters.store_id);
  if (tab !== 'all') qy = qy.eq('status', tab); else if (inbox) qy = qy.neq('status', 'draft');
  if (dated) qy = rb.apply(qy, inbox ? 'sent_at' : 'created_at');
  { const ids = await searchIds('mrf', q); if (ids && !ids.length) return []; if (ids) qy = qy.in('id', ids); }
  rows = await run(orderBy(qy, sort, inbox ? 'sent_at' : 'created_at').range(from, to));
  return rows;
}

/* =================================================================== WORKSHOP LIST */
export async function list(ctx) {
  const root = h('div'); let cur = ctx.query.tab || 'all';
  const DATED = new Set(['all', 'closed', 'home']);
  const rb = rangeBar({ onApply: () => tbl.reset() });
  const sync = () => rb.show(DATED.has(cur), DATED.has(cur) ? '' : 'All items on this tab are shown, whatever their date.');
  const tabs = tabsBar({ active: cur, tabs: [{ key: 'all', label: 'All' }, { key: 'draft', label: 'Drafted MRFs' }, { key: 'sent', label: 'Sent to store' }, { key: 'unattended', label: 'Unattended MRFs' }, { key: 'returned', label: 'Returned by store' }, { key: 'closed', label: 'Closed' }, ...(isWs() ? [{ key: 'home', label: 'Our vehicles elsewhere' }] : [])], onChange: (k) => { cur = k; sync(); tbl.reset(); } });
  const mineWs = () => (isWs() ? myWorkshopIds() : null);
  const tbl = dataTable({
    exportName: 'mrfs', defaultSort: { key: 'created_at', dir: 'desc' }, searchPlaceholder: 'Search MRF no, job card no or vehicle (3+ letters)...', pageSize: 50,
    rowClass: (r) => (r.status === 'returned' ? 'row-warn' : ''),
    filters: [...(seesAll() ? [{ key: 'workshop_id', label: 'All workshops', options: S.workshops.map((w) => ({ value: w.id, label: w.name })) }] : []),
      { key: 'store_id', label: 'All stores', options: S.stores.map((w) => ({ value: w.id, label: w.name })) }],
    columns: [
      { key: 'mrf_no', label: 'MRF no', sk: 'mrf_no', render: (r) => h('span', { class: 'cell-main mono' }, r.mrf_no || 'DRAFT') },
      { key: 'jc', label: 'Job card', value: jcNo, render: (r) => (isFac(r) ? badge('Facility', 'purple', true) : isComb(r) ? badge('Combined', 'teal', true) : r.mrf_type === 'outsourcing' ? h('div', null, h('a', { href: r.cjc_id ? `#/sjc/${r.cjc_id}` : `#/jobcards/${r.job_card_id}`, class: 'mono', onClick: (e) => e.stopPropagation() }, r.job_cards?.jc_no || r.consumable_jcs?.cjc_no || '—'), h('div', null, badge(r.cjc_id ? 'Spare store request' : 'Outsourcing', 'purple', true))) : h('a', { href: `#/jobcards/${r.job_card_id}`, class: 'mono', onClick: (e) => e.stopPropagation() }, jcNo(r))) },
      { key: 'reg', label: 'Vehicle', value: reg },
      ...(seesAll() ? [{ key: 'workshop_id', label: 'Workshop', value: (r) => wsName(r.workshop_id) }] : []),
      { key: 'store_id', label: 'Store', value: (r) => storeName(r.store_id) },
      { key: 'company_id', label: 'Company', value: (r) => (r.company_id ? companyName(r.company_id) : '') },
      { key: 'lines', label: 'Items', num: true, value: (r) => cnt(r.mrf_lines) },
      { key: 'dcs', label: 'Challans', num: true, value: (r) => cnt(r.delivery_challans) },
      { key: 'wait', label: 'Waiting (days)', num: true, value: (r) => (unattended(r) ? waitDays(r) : ''), render: (r) => (unattended(r) ? badge(`${waitDays(r)} d`, waitDays(r) >= 3 ? 'danger' : 'warn', true) : '—') },
      { key: 'status', label: 'Status', render: (r) => h('div', null, statusBadge('mrf', r.status), whTags(r)) },
      { key: 'created_at', label: 'Raised', sk: 'created_at', render: (r) => h('div', null, h('div', null, fmtDateTime(r.sent_at || r.created_at)), h('div', { class: 'cell-sub' }, userName(r.created_by))) },
      { key: 'x', label: '', sortable: false, exportable: false, render: (r) => (isManager() && ['sent', 'returned'].includes(r.status) ? h('div', { class: 'actions' }, btn('Close', { cls: 'sm danger ghost', onClick: act(() => closeMrf(r)) })) : null) },
    ],
    server: { async fetch({ from, to, q, sort, filters }) { return fetchMrfPage({ tab: cur, dated: DATED.has(cur), rb, q, sort, filters, from, to, ws: mineWs() }); } },
    isFiltered: () => DATED.has(cur),
    onRowClick: (r) => navigate(`/mrfs/${r.id}`),
    empty: { icon: 'clipboard', title: 'No material requests', text: 'Open a job card and press "Raise MRF", or create a Facility MRF to stock up the workshop.' },
  });
  async function closeMrf(r) {
    const reason = await promptBox({ title: `Close ${r.mrf_no}`, message: 'Once closed, stores can no longer issue products against this MRF. Draft challans are discarded.', label: 'Reason', tone: 'danger', confirmText: 'Close MRF' });
    if (!reason) return; await rpc('mrf_close', { p_id: r.id, p_reason: reason }); toast('MRF closed', 'warn'); await load();
  }
  async function counts() {
    const c = {};
    await Promise.all(['draft', 'sent', 'returned'].map(async (st) => {
      let qy = sb.from('mrfs').select('id', { count: 'exact', head: true }).eq('status', st); if (mineWs()) qy = eqCol(qy, 'workshop_id', mineWs());
      try { c[st] = await countOf(qy); } catch { /* ignore */ }
    }));
    try { c.unattended = await countOf(sb.rpc('mrf_unattended_list', mineWs() ? { p_workshops: pgArr(mineWs()) } : {}, { count: 'exact', head: true })); } catch { /* ignore */ }
    tabs.setCounts(c);
  }
  async function load() { await Promise.all([tbl.reload(), counts()]); }
  sync();
  const newFac = async () => { const r = await run(sb.from('mrfs').insert({ mrf_type: 'facility', workshop_id: myWorkshopId() }).select('id').single()); navigate(`/mrfs/${r.id}`); };
  const newComb = async () => { const r = await run(sb.from('mrfs').insert({ mrf_type: 'combined', workshop_id: myWorkshopId() }).select('id').single()); navigate(`/mrfs/${r.id}`); };
  root.append(pageHead({ title: 'Material Requests', actions: isWs() ? h('div', { class: 'row', style: { gap: '8px' } }, combOn() ? btn('New Combined MRF', { cls: 'primary', icon: 'plus', onClick: act(newComb) }) : null, btn('New Facility MRF', { cls: 'primary', icon: 'plus', onClick: act(newFac) })) : null, sub: isManager() ? 'Monitor requests and the challans issued against them. You can close a request that is no longer needed.' : 'Drafts stay here until you send them to a store.' }),
    h('div', { class: 'card' }, h('div', { style: { padding: '0 12px' } }, tabs), rb.el, tbl.el));
  await Promise.all([tbl.reset(), counts()]);
  return { el: root, refresh: load };
}

/* =================================================================== PRINT */
export function mrfPrintHtml(m, lines, jc) {
  const v = vehicleById(jc?.vehicle_id); const w = wsById(m.workshop_id); const s = storeById(m.store_id);
  const rd = v ? [v.has_odometer && jc.odometer != null ? `Odometer ${fmtNum(jc.odometer, 1)} km` : '', v.has_engine_hour && jc.engine_hour != null ? `Engine hr ${fmtNum(jc.engine_hour, 1)}` : '', v.has_aux_hour && jc.aux_hour != null ? `Aux hr ${fmtNum(jc.aux_hour, 1)}` : ''].filter(Boolean).join(' · ') : '';
  const blank = Array.from({ length: Math.max(0, 8 - lines.length) }, () => `<tr class="blankrow"><td></td><td></td><td></td><td></td>${m.mrf_type === 'combined' ? '<td></td>' : ''}</tr>`).join('');
  return `${docHeader({ title: m.mrf_type === 'facility' ? 'Facility Material Request' : m.mrf_type === 'combined' ? 'Combined Material Request' : m.mrf_type === 'outsourcing' ? 'Outsourcing Request' : 'Material Request', no: m.mrf_no, status: m.status === 'draft' ? 'Draft' : m.status, company: companyById(m.company_id) })}
    <div class="grid2">
      ${box('From - Workshop', `<div class="big">${esc(w?.name)}</div>${esc(w?.address || '')}<br>${esc([w?.contact_name, w?.contact_phone].filter(Boolean).join(' · '))}`)}
      ${box('To - Store', `<div class="big">${esc(s?.name || '—')}</div>${esc(s?.address || '')}<br>${esc([s?.contact_name, s?.contact_phone].filter(Boolean).join(' · '))}`)}
    </div>
    <div class="grid3">
      ${m.mrf_type === 'combined' ? box('Request type', '<div class="big">Combined MRF</div>One request, several job cards') + box('Purpose', 'Items are issued to the job card shown against each line') : m.mrf_type === 'facility' ? box('Request type', '<div class="big">Facility MRF</div>For workshop stock (no vehicle)') + box('Purpose', 'Stock replenishment') : box('Job card', `<div class="big">${esc(jc?.jc_no || '—')}</div>${esc(jc?.complaint_type || '')}`) + box(jc?.asset_id ? 'Vehicle / Asset' : 'Vehicle', `<div class="big">${esc(unitLabel(jc) || '—')}</div>${esc([v?.make, v?.model].filter(Boolean).join(' '))}<br>${esc(rd)}`)}
      ${box('Raised', `${esc(fmtDateTime(m.sent_at || m.created_at))}<br>${esc(userName(m.created_by))}`)}
    </div>
    ${m.mrf_type === 'outsourcing' ? `<div class="write"><div class="wl">Request description</div><div class="wb">${esc(m.remarks || '')}</div></div>` : `    <table><thead><tr><th style="width:28px">#</th><th>Item requested</th><th class="num" style="width:70px">Qty</th>${m.mrf_type === 'combined' ? '<th style="width:110px">Job card</th>' : ''}<th style="width:28%">Remarks</th></tr></thead><tbody>
      ${lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.item_text)}</td><td class="num">${fmtNum(l.qty)}</td>${m.mrf_type === 'combined' ? `<td>${esc(l.job_cards?.jc_no || '')}</td>` : ''}<td>${esc(l.remarks || '')}</td></tr>`).join('')}${blank}</tbody></table>
    ${m.remarks ? `<div class="note"><b>Remarks:</b> ${esc(m.remarks)}</div>` : ''}`}
    ${v?.home_workshop_id && v.home_workshop_id !== m.workshop_id ? `<div class="note"><b>Home workshop:</b> ${esc(wsName(v.home_workshop_id))} (vehicle ${esc(v.reg_no)})</div>` : ''}
    <div class="sig"><div>Requested by</div><div>${esc(mgrTitle(m.workshop_id))}</div><div>Store In-charge</div><div>Received by</div></div>
    ${docFooter(S.profile.full_name)}`;
}

/* =================================================================== WORKSHOP DETAIL / FORM */
export async function detail(ctx) {
  const t0 = await run(sb.from('mrfs').select('mrf_type').eq('id', ctx.params.id).maybeSingle());
  if (t0?.mrf_type === 'outsourcing') return (await import('./outsourcing.js')).workshopDetail(ctx);
  const id = ctx.params.id; const root = h('div'); const view = { el: root, isForm: false };
  let m, jc, lines = [], dcs = [], dclines = [], openJc = []; let canEdit = false; let lockMsg = null; let auto = null; let st = null;

  async function load() {
    m = await run(sb.from('mrfs').select('*').eq('id', id).maybeSingle());
    if (!m) throw new Error('MRF not found or no access.');
    [jc, lines, dcs] = await Promise.all([
      (m.job_card_id ? run(sb.from('job_cards').select('*').eq('id', m.job_card_id).maybeSingle()) : Promise.resolve(null)),
      run(sb.from('mrf_lines').select('*, job_cards(jc_no, vehicle_id, asset_id, status)').eq('mrf_id', id).order('line_no')),
      run(sb.from('delivery_challans').select('*').eq('mrf_id', id).order('created_at')),
    ]);
    if (m.mrf_type === 'combined' && ['draft', 'returned'].includes(m.status)) openJc = await fetchAll(() => sb.from('job_cards').select('id, jc_no, vehicle_id, asset_id, complaint').eq('workshop_id', m.workshop_id).eq('status', 'open').eq('jc_type', 'regular').order('jc_no'));
    dclines = dcs.length ? await run(sb.from('dc_lines').select('*').in('dc_id', dcs.map((d) => d.id)).order('line_no')) : [];
  }
  const editable = () => isWs() && isMyWs(m.workshop_id) && ['draft', 'returned'].includes(m.status);
  async function acquire() {
    canEdit = false; lockMsg = null; if (!editable()) return;
    const r = await lockDoc('mrf', id); if (r.ok) canEdit = true; else lockMsg = `${r.holder} is editing this MRF right now.`;
  }
  async function reloadAll() { if (auto) await auto.flush().catch(() => {}); const had = canEdit; await load(); await acquire(); if (had && !canEdit) await unlockDoc('mrf', id); draw(); }

  async function save() {
    if (!canEdit || !st) return;
    const patch = { remarks: st.remarks.value || null, company_id: st.company.getValue() || null };
    if (m.status === 'draft') patch.store_id = st.store.getValue();
    await run(sb.from('mrfs').update(patch).eq('id', id));
    Object.assign(m, patch);
    const keep = st.lines.filter((l) => l.item_text.trim() || num(l.qty) > 0);
    await run(sb.from('mrf_lines').delete().eq('mrf_id', id));
    if (keep.length) await run(sb.from('mrf_lines').insert(keep.map((l, i) => ({ mrf_id: id, line_no: i + 1, item_text: l.item_text.trim() || '(item)', qty: num(l.qty) > 0 ? num(l.qty) : 1, remarks: l.remarks || null, job_card_id: isComb(m) ? (l.job_card_id || null) : null }))));
  }

  function draw() {
    root.replaceChildren(); view.isForm = canEdit; auto = canEdit ? autosaver({ save }) : null;
    ctx.setTitle(m.mrf_no || 'New MRF', wsName(m.workshop_id));
    const dis = !canEdit; const returned = m.status === 'returned';
    const openJcs = S.workshops && null;
    // the job card is locked: an MRF always belongs to the job card it was raised from
    const jcSel = selectBox({ options: jc ? [{ value: jc.id, label: jc.jc_no, sub: `${unitLabel(jc)} · ${(jc.complaint || '').slice(0, 50)}` }] : [], value: m.job_card_id, disabled: true, clearable: false });
    const storeSel = selectBox({ options: storeOptions(true), value: m.store_id, disabled: dis || returned, clearable: false, placeholder: 'Select store', onChange: () => auto?.trigger() });
    const vCo = jc ? (vehicleById(jc.vehicle_id)?.company_id || assetById(jc.asset_id)?.company_id) : null;   // company of the vehicle - locked when known
    const companySel = selectBox({ options: companyOptions(true, vCo || m.company_id), value: vCo || m.company_id, disabled: dis || !!vCo, clearable: false, placeholder: 'Select company', onChange: () => auto?.trigger() });
    const remarks = textarea({ value: m.remarks || '', disabled: dis, rows: 2, placeholder: 'Optional remarks for the store' });
    remarks.addEventListener('input', () => auto?.trigger());
    st = { jc: jcSel, store: storeSel, company: companySel, remarks, lines: lines.map((l) => ({ item_text: l.item_text, qty: l.qty, remarks: l.remarks || '', job_card_id: l.job_card_id || null, store_status: l.store_status, store_note: l.store_note })) };
    if (canEdit && !st.lines.length) st.lines.push({ item_text: '', qty: '', remarks: '', job_card_id: null });

    const grid = h('div', { class: 'lines-wrap' });
    function drawLines() {
      const tb = h('tbody');
      st.lines.forEach((l, i) => {
        const t = inp({ value: l.item_text, placeholder: 'Describe the item (e.g. Brake pad - front, Tata 1109)', disabled: dis }); t.oninput = () => { l.item_text = t.value; auto?.trigger(); };
        const q = inp({ type: 'number', min: '0', step: 'any', value: l.qty, placeholder: 'Qty', disabled: dis, style: { minWidth: '80px' } }); q.oninput = () => { l.qty = q.value; auto?.trigger(); };
        const r = inp({ value: l.remarks, placeholder: 'Remarks', disabled: dis }); r.oninput = () => { l.remarks = r.value; auto?.trigger(); };
        const jcCell = isComb(m) ? h('td', { style: { minWidth: '210px' } }, dis ? h('span', { class: 'mono' }, lines[i]?.job_cards?.jc_no || '') : (() => { const sb2 = selectBox({ options: openJc.map((j) => ({ value: j.id, label: j.jc_no, sub: `${vehicleById(j.vehicle_id)?.reg_no || ''} · ${(j.complaint || '').slice(0, 40)}` })), value: l.job_card_id, placeholder: 'Select open job card', clearable: false, onChange: (v) => { l.job_card_id = v; auto?.trigger(); } }); return sb2; })()) : null;
        tb.appendChild(h('tr', null, h('td', { class: 'n' }, i + 1), h('td', { style: { minWidth: '240px' } }, t), h('td', null, q), jcCell, h('td', { style: { minWidth: '150px' } }, r),
          h('td', { style: { width: '48px' } }, canEdit ? iconBtn('trash', 'Remove line', () => { st.lines.splice(i, 1); if (!st.lines.length) st.lines.push({ item_text: '', qty: '', remarks: '', job_card_id: null }); drawLines(); auto?.trigger(); }) : (l.store_status && l.store_status !== 'open' ? statusBadge('line', l.store_status) : null))));
      });
      grid.replaceChildren(h('table', { class: 'lines' }, h('thead', null, h('tr', null, h('th'), h('th', null, 'Item (plain text)'), h('th', null, 'Qty'), isComb(m) ? h('th', null, 'Job card') : null, h('th', null, 'Remarks'), h('th'))), tb));
      if (canEdit) grid.appendChild(h('div', { style: { marginTop: '10px' } }, btn('Add item', { cls: 'sm', icon: 'plus', onClick: () => { st.lines.push({ item_text: '', qty: '', remarks: '', job_card_id: null }); drawLines(); const ins = grid.querySelectorAll('tbody tr:last-child input'); ins[0]?.focus(); } })));
    }
    drawLines();

    const acts = [btn('Print', { cls: 'sm', icon: 'printer', onClick: act(print) })];
    if (canEdit && m.status === 'draft') acts.push(btn('Delete draft', { cls: 'danger ghost sm', icon: 'trash', onClick: act(delDraft) }));
    if (canEdit) acts.push(btn(returned ? 'Re-send to store' : 'Send to store', { cls: 'primary', icon: 'send', onClick: act(send) }));
    acts.push(...workshopButtons(m, async () => { await load(); draw(); }));
    if (isManager() && isMyWs(m.workshop_id) && ['sent', 'returned'].includes(m.status)) acts.push(btn('Close MRF', { cls: 'danger ghost sm', icon: 'ban', onClick: act(close) }));

    root.append(
      h('div', { class: 'page-head' }, h('div', null, h('div', { class: 'row' }, h('h1', null, m.mrf_no || (isFac(m) ? 'New Facility MRF' : isComb(m) ? 'New Combined MRF' : 'New MRF')), isFac(m) ? badge('Facility', 'purple', true) : isComb(m) ? badge('Combined', 'teal', true) : null, statusBadge('mrf', m.status), m.revision ? badge(`Revision ${m.revision}`, 'purple', true) : null), h('p', null, `${wsName(m.workshop_id)} → ${m.store_id ? storeName(m.store_id) : 'select store'}`)),
        h('div', { class: 'actions' }, auto ? auto.el : null, acts)),
      isWs() && !isMyWs(m.workshop_id) ? h('div', { class: 'mb' }, banner('info', `View only - raised by ${wsName(m.workshop_id)} for a vehicle whose home workshop is yours.`, 'eye')) : null,
      lockMsg ? h('div', { class: 'mb' }, banner('warn', lockMsg)) : null,
      ...whBlocks(m, lines, reloadAll),
      returned ? h('div', { class: 'mb' }, banner('warn', h('span', null, h('b', null, 'Returned by store: '), m.return_reason || '', ' - make the changes and re-send.'))) : null,
      m.status === 'closed' ? h('div', { class: 'mb' }, banner('info', `Closed ${fmtDateTime(m.closed_at)} by ${userName(m.closed_by)}${m.close_reason ? ' - ' + m.close_reason : ''}`, 'lock')) : null,
      card({ title: 'Request details', cls: 'mb', body: h('div', { class: 'col' },
        h('div', { class: 'form-grid' }, (isFac(m) || isComb(m)) ? null : field('Job card', jcSel, { required: true, hint: 'Locked - this MRF belongs to this job card only. To raise an MRF for another job card, open that job card and raise it from there.' }), field('Store', storeSel, { required: true }), field('Company', companySel, { required: true, hint: vCo ? 'Locked - taken from the vehicle master. It cannot be changed here.' : 'For documentation only - printed on the MRF and its delivery challans.' })),
        isComb(m) ? banner('info', h('span', null, h('b', null, 'Combined MRF: '), 'one request for several job cards. Pick the open job card against every item. Once the store issues and you acknowledge the delivery, each item goes straight into its own job card. All job cards must belong to the same company. If a job card is completed before the delivery arrives, that item goes to your workshop stock instead (you will be warned).')) : null,
        isFac(m) ? banner('info', 'Facility MRF: items received against this request go straight into your workshop stock once you acknowledge the delivery. Use them on job cards later from workshop stock.') : null,
        jc ? kv([['Vehicle / asset', unitLabel(jc)], ['Complaint type', jc.complaint_type], ['Complaint', jc.complaint]]) : null) }),
      card({ title: 'Items requested', cls: 'mb', body: h('div', { class: 'col' }, grid, field('Remarks', remarks)) }),
      dcs.length ? dcCard() : null);
  }

  function dcCard() {
    return card({ title: 'Delivery challans issued against this MRF', cls: 'mb', body: h('div', { class: 'col' }, dcs.map((d) => {
      const ls = dclines.filter((l) => l.dc_id === d.id);
      return h('div', { class: 'card', style: { boxShadow: 'none' } },
        h('div', { class: 'card-head' }, h('div', null, h('a', { class: 'bold mono', href: `#/receipts/${d.id}` }, d.dc_no || 'Draft'), h('span', { class: 'small muted' }, ` · ${fmtDateTime(d.issued_at)}`)), statusBadge('dc', d.status)),
        h('div', { class: 'card-body' }, ls.map((l) => h('div', { class: 'row between', style: { padding: '4px 0' } }, h('span', null, productById(l.product_id)?.description || '?'), h('span', { class: 'muted' }, `${fmtNum(l.qty)} ${productById(l.product_id)?.uom || ''}`)))));
    })) });
  }

  async function print() { if (auto) await auto.flush().catch(() => {}); const ls = canEdit ? st.lines.filter((l) => l.item_text.trim()).map((l) => ({ ...l, job_cards: l.job_cards || (l.job_card_id ? { jc_no: openJc.find((j) => j.id === l.job_card_id)?.jc_no } : null) })) : lines; if (!ls.length) throw new Error('Add at least one item first.'); const mm = { ...m, store_id: canEdit ? st.store.getValue() : m.store_id, remarks: canEdit ? st.remarks.value : m.remarks }; printPreview(m.mrf_no || 'MRF', mrfPrintHtml(mm, ls.map((l) => ({ ...l, qty: num(l.qty) })), jc)); }
  async function send() {
    if (!st.store.getValue()) { st.store.markInvalid(); throw new Error('Select the store'); }
    const ok = st.lines.filter((l) => l.item_text.trim() && num(l.qty) > 0);
    if (!ok.length) throw new Error('Add at least one item with a quantity');
    if (ok.length !== st.lines.filter((l) => l.item_text.trim() || l.qty).length) throw new Error('Every line needs both an item description and a quantity');
    if (isComb(m) && ok.some((l) => !l.job_card_id)) throw new Error('Select the job card for every item');
    st.lines = ok; await auto.flush();
    const no = await rpc('mrf_send', { p_id: id }); toast(`MRF ${no} sent to ${storeName(st.store.getValue())}`); await reloadAll();
  }
  async function delDraft() { if (!(await confirmBox({ title: 'Delete this draft MRF?', message: 'This cannot be undone.', tone: 'danger', confirmText: 'Delete' }))) return; auto.disable(); canEdit = false; await run(sb.from('mrfs').delete().eq('id', id)); toast('Draft deleted'); navigate('/mrfs'); }
  async function close() { const r = await promptBox({ title: `Close ${m.mrf_no}`, message: 'Stores will no longer be able to issue products against this MRF.', label: 'Reason', tone: 'danger', confirmText: 'Close MRF' }); if (!r) return; await rpc('mrf_close', { p_id: id, p_reason: r }); toast('MRF closed', 'warn'); await reloadAll(); }

  await load(); await acquire(); draw();
  view.flush = async () => { if (auto) await auto.flush(); };
  view.destroy = async () => {
    if (canEdit) {
      try { if (auto) await auto.flush(); } catch { /* ignore */ }
      try { if (m.status === 'draft' && !st.lines.some((l) => l.item_text.trim()) && !st.remarks.value.trim() && !st.store.getValue()) await sb.from('mrfs').delete().eq('id', id).eq('status', 'draft'); } catch { /* ignore */ }
      await unlockDoc('mrf', id);
    }
  };
  view.refresh = async () => { if (canEdit || document.querySelector('.overlay')) return; await load(); draw(); };
  return view;
}

/* =================================================================== STORE INBOX */
export async function storeInbox(ctx) {
  const root = h('div'); let cur = ctx.query.tab || 'sent';
  const DATED = new Set(['all', 'closed']);
  const rb = rangeBar({ onApply: () => tbl.reset() });
  const sync = () => rb.show(DATED.has(cur), DATED.has(cur) ? '' : 'All items on this tab are shown, whatever their date.');
  const myStore = () => (!seesAll() && isStore() ? myStoreIds() : null);
  const tabs = tabsBar({ active: cur, tabs: [{ key: 'sent', label: 'Waiting for issue' }, { key: 'unattended', label: 'Unattended MRFs' }, { key: 'returned', label: 'Returned to workshop' }, { key: 'closed', label: 'Closed' }, { key: 'all', label: 'All' }], onChange: (k) => { cur = k; sync(); tbl.reset(); } });
  const tbl = dataTable({
    exportName: 'mrf-inbox', defaultSort: { key: 'sent_at', dir: 'asc' }, searchPlaceholder: 'Search MRF no, job card no or vehicle (3+ letters)...', pageSize: 50,
    filters: [{ key: 'workshop_id', label: 'All workshops', options: S.workshops.map((w) => ({ value: w.id, label: w.name })) }, ...(seesAll() ? [{ key: 'store_id', label: 'All stores', options: S.stores.map((w) => ({ value: w.id, label: w.name })) }] : [])],
    columns: [
      { key: 'mrf_no', label: 'MRF no', sk: 'mrf_no', render: (r) => h('span', { class: 'cell-main mono' }, r.mrf_no) },
      { key: 'workshop_id', label: 'Workshop', value: (r) => wsName(r.workshop_id) },
      ...(seesAll() ? [{ key: 'store_id', label: 'Store', value: (r) => storeName(r.store_id) }] : []),
      { key: 'company_id', label: 'Company', value: (r) => (r.company_id ? companyName(r.company_id) : '') },
      { key: 'jc', label: 'Job card', value: jcNo }, { key: 'reg', label: 'Vehicle', value: reg },
      { key: 'lines', label: 'Items', num: true, value: (r) => cnt(r.mrf_lines) }, { key: 'dcs', label: 'Challans', num: true, value: (r) => cnt(r.delivery_challans) },
      { key: 'wait', label: 'Waiting (days)', num: true, value: (r) => (unattended(r) ? waitDays(r) : ''), render: (r) => (unattended(r) ? badge(`${waitDays(r)} d`, waitDays(r) >= 3 ? 'danger' : 'warn', true) : '—') },
      { key: 'status', label: 'Status', render: (r) => h('div', null, statusBadge('mrf', r.status), whTags(r)) },
      { key: 'sent_at', label: 'Received', sk: 'sent_at', render: (r) => h('div', null, h('div', null, fmtDateTime(r.sent_at)), h('div', { class: 'cell-sub' }, userName(r.created_by))) },
    ],
    server: { async fetch({ from, to, q, sort, filters }) { return fetchMrfPage({ tab: cur, dated: DATED.has(cur), rb, q, sort, filters, from, to, st: myStore(), inbox: true }); } },
    isFiltered: () => DATED.has(cur),
    onRowClick: (r) => navigate(`/inbox/${r.id}`),
    empty: { icon: 'inbox', title: 'Inbox is empty', text: 'Material requests sent by workshops appear here.' },
  });
  async function counts() {
    const c = {};
    await Promise.all(['sent', 'returned'].map(async (st) => {
      let qy = sb.from('mrfs').select('id', { count: 'exact', head: true }).eq('status', st); if (myStore()) qy = eqCol(qy, 'store_id', myStore());
      try { c[st] = await countOf(qy); } catch { /* ignore */ }
    }));
    try { c.unattended = await countOf(sb.rpc('mrf_unattended_list', myStore() ? { p_stores: pgArr(myStore()) } : {}, { count: 'exact', head: true })); } catch { /* ignore */ }
    tabs.setCounts(c);
  }
  async function load() { await Promise.all([tbl.reload(), counts()]); }
  sync();
  root.append(pageHead({ title: 'MRF Inbox', sub: 'Oldest request first. Open a request to issue products with a delivery challan.' }), h('div', { class: 'card' }, h('div', { style: { padding: '0 12px' } }, tabs), rb.el, tbl.el));
  await Promise.all([tbl.reset(), counts()]);
  return { el: root, refresh: load };
}

/* =================================================================== STORE DETAIL */
export async function storeDetail(ctx) {
  const t0 = await run(sb.from('mrfs').select('mrf_type').eq('id', ctx.params.id).maybeSingle());
  if (t0?.mrf_type === 'outsourcing') return (await import('./outsourcing.js')).storeDetail(ctx);
  const id = ctx.params.id; const root = h('div'); const view = { el: root };
  let m, jc, lines, dcs;
  async function load() {
    m = await run(sb.from('mrfs').select('*').eq('id', id).maybeSingle()); if (!m || m.status === 'draft') throw new Error('MRF not found.');
    [jc, lines, dcs] = await Promise.all([(m.job_card_id ? run(sb.from('job_cards').select('*').eq('id', m.job_card_id).maybeSingle()) : Promise.resolve(null)), run(sb.from('mrf_lines').select('*, job_cards(jc_no, vehicle_id)').eq('mrf_id', id).order('line_no')), run(sb.from('delivery_challans').select('*').eq('mrf_id', id).order('created_at'))]);
  }
  const mine = () => isStore() && isMyStore(m.store_id);
  function draw() {
    root.replaceChildren(); ctx.setTitle(m.mrf_no, storeName(m.store_id));
    const open = m.status === 'sent'; const v = vehicleById(jc?.vehicle_id);
    const acts = [btn('Print', { cls: 'sm', icon: 'printer', onClick: () => printPreview(m.mrf_no, mrfPrintHtml(m, lines, jc)) })];
    if (mine() && open) acts.push(...storeButtons(m, async () => { await load(); draw(); }, dcs || []));
    if (mine() && open) acts.push(btn('Return to workshop', { cls: 'sm', icon: 'undo', onClick: act(returnMrf) }), btn('Create delivery challan', { cls: 'primary', icon: 'truck', onClick: act(newDc) }));
    const t = dataTable({ hideToolbar: true, hideFooter: true, autoHeight: true, pageSize: 200, rows: lines, rowClass: (r) => (r.store_status === 'fulfilled' ? 'row-ok' : r.store_status === 'rejected' ? 'row-danger' : ''),
      columns: [
        { key: 'line_no', label: '#', num: true }, { key: 'item_text', label: 'Item requested', render: (r) => h('span', { class: 'cell-main' }, r.item_text) },
        { key: 'qty', label: 'Qty', num: true, render: (r) => fmtNum(r.qty) }, ...(isComb(m) ? [{ key: 'jc_no', label: 'Job card', value: (r) => r.job_cards?.jc_no || '' }] : []), { key: 'remarks', label: 'Remarks' },
        { key: 'store_status', label: 'Store status', render: (r) => h('div', null, statusBadge('line', r.store_status), r.store_note ? h('div', { class: 'cell-sub' }, r.store_note) : null) },
        { key: 'x', label: '', sortable: false, render: (r) => (mine() && open ? h('div', { class: 'actions' }, r.store_status !== 'fulfilled' ? btn('Mark fulfilled', { cls: 'sm', onClick: act(() => setLine(r, 'fulfilled')) }) : btn('Reopen', { cls: 'sm', onClick: act(() => setLine(r, 'open')) }), r.store_status !== 'rejected' ? btn('Reject', { cls: 'sm danger ghost', onClick: act(() => setLine(r, 'rejected', true)) }) : null) : null) },
      ] });
    root.append(
      h('div', { class: 'page-head' }, h('div', null, h('div', { class: 'row' }, h('h1', null, m.mrf_no), statusBadge('mrf', m.status), m.revision ? badge(`Revision ${m.revision}`, 'purple', true) : null), h('p', null, `${wsName(m.workshop_id)} · received ${fmtDateTime(m.sent_at)}`)), h('div', { class: 'actions' }, acts)),
      ...whBlocks(m, lines, async () => { await load(); draw(); }),
      m.status === 'closed' ? h('div', { class: 'mb' }, banner('danger', `${m.cancelled_at ? 'Cancelled' : 'Closed'}: ${m.close_reason || ''}. Products can no longer be issued.`, 'lock')) : null,
      m.status === 'returned' ? h('div', { class: 'mb' }, banner('warn', `Returned to workshop for changes: ${m.return_reason || ''}`)) : null,
      isComb(m) ? card({ title: 'Combined MRF', cls: 'mb', body: banner('info', 'One request for several job cards. Each item shows its job card. When you issue the challan, keep every line against its own request item - on acknowledgement the workshop receives each item straight into its job card.') }) : isFac(m) ? card({ title: 'Facility MRF', cls: 'mb', body: banner('info', 'This request is for workshop stock (no vehicle / job card). Issue products with a delivery challan as usual.') }) : card({ title: 'Vehicle & job card (recorded for your documentation)', cls: 'mb', body: kv([['Job card', jc?.jc_no], ['Vehicle', v?.reg_no], ['Make / model', [v?.make, v?.model].filter(Boolean).join(' ')], ['Odometer', jc?.odometer != null ? `${fmtNum(jc.odometer, 1)} km` : null], ['Engine hour', jc?.engine_hour != null ? fmtNum(jc.engine_hour, 1) : null], ['Aux hour', jc?.aux_hour != null ? fmtNum(jc.aux_hour, 1) : null], ['Complaint type', jc?.complaint_type], ['Complaint', jc?.complaint], ['Raised by', userName(m.created_by)]]) }),
      card({ title: 'Items requested', flush: true, cls: 'mb', body: t.el }),
      m.remarks ? h('div', { class: 'mb' }, banner('info', `Remarks: ${m.remarks}`)) : null,
      card({ title: 'Delivery challans for this MRF', cls: 'mb', flush: !!dcs.length, body: dcs.length ? h('table', { class: 'dt stack' }, h('thead', null, h('tr', null, ['DC no', 'Status', 'Created', ''].map((x) => h('th', null, x)))), h('tbody', null, dcs.map((d) => h('tr', { class: 'clickable', onClick: () => navigate(`/dcs/${d.id}`) }, h('td', { 'data-label': 'DC no' }, h('span', { class: 'cell-main mono' }, d.dc_no || 'DRAFT')), h('td', { 'data-label': 'Status' }, statusBadge('dc', d.status)), h('td', { 'data-label': 'Created' }, fmtDateTime(d.issued_at || d.created_at)), h('td', { 'data-label': '' }, icon('chevRight')))))) : emptyState({ icon: 'truck', title: 'No challans yet', text: open ? 'Press "Create delivery challan" to issue products.' : '' }) }));
  }
  async function setLine(r, status, ask) { let note = null; if (ask) { note = await promptBox({ title: 'Reject this line', label: 'Reason', confirmText: 'Reject line', tone: 'danger' }); if (!note) return; } await rpc('mrf_line_set', { p_line: r.id, p_status: status, p_note: note }); await load(); draw(); }
  async function returnMrf() { const r = await promptBox({ title: 'Return MRF to workshop', message: 'The workshop can edit and re-send it. Draft challans for this MRF are discarded.', label: 'What should the workshop change?', confirmText: 'Return MRF' }); if (!r) return; await rpc('mrf_return', { p_id: id, p_reason: r }); toast('MRF returned to workshop', 'warn'); await load(); draw(); }
  async function newDc() { const r = await run(sb.from('delivery_challans').insert({ store_id: m.store_id, mrf_id: id }).select('id').single()); navigate(`/dcs/${r.id}`); }
  await load(); draw();
  view.refresh = async () => { if (document.querySelector('.overlay')) return; await load(); draw(); };
  return view;
}
