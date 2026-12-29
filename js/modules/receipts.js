// Workshop side: receive & acknowledge materials issued by stores
import { sb, S, run, rpc, fetchAll, isAdmin, isWs, myWorkshopId, wsName, storeName, productById, vehicleById, userName, lockDoc, unlockDoc, seesAll, eqCol, myWorkshopIds, myStoreIds, pgArr, isMyWs } from '../core/api.js';
import { h, icon, pageHead, card, btn, act, toast, statusBadge, badge, confirmBox, promptBox, banner, kv, tabsBar, inp } from '../core/ui.js';
import { dataTable } from '../core/table.js';
import { rangeBar, searchIds, orderBy, countOf } from '../core/paged.js';
import { navigate } from '../core/router.js';
import { printPreview } from '../core/print.js';
import { dcPrintHtml } from './dc.js';
import { fmtDateTime, fmtNum, fmtMoney, num, round } from '../core/format.js';

const embed = '*, mrfs(mrf_no, mrf_type), job_cards(jc_no,vehicle_id), consumable_jcs(cjc_no), dc_lines(amount,ack_status)';

export async function list(ctx) {
  const root = h('div'); let cur = ctx.query.tab || 'issued';
  const DATED = new Set(['acknowledged', 'reversed', 'all']);
  const rb = rangeBar({ onApply: () => tbl.reset() });
  const sync = () => rb.show(DATED.has(cur), DATED.has(cur) ? '' : 'Everything still waiting for you is shown, whatever its date.');
  const mineWs = () => (isWs() ? myWorkshopIds() : null);
  const tabs = tabsBar({ active: cur, tabs: [{ key: 'issued', label: 'To acknowledge' }, { key: 'acknowledged', label: 'Acknowledged' }, { key: 'reversed', label: 'Reversed' }, { key: 'all', label: 'All' }], onChange: (k) => { cur = k; sync(); tbl.reset(); } });
  const tbl = dataTable({
    exportName: 'receipts', defaultSort: { key: 'issued_at', dir: 'desc' }, searchPlaceholder: 'Search DC no, MRF no, job card no or vehicle (3+ letters)...', pageSize: 50,
    rowClass: (r) => (r.status === 'issued' ? 'row-warn' : r.status === 'reversed' ? 'row-muted' : ''),
    filters: [{ key: 'store_id', label: 'All stores', options: S.stores.map((w) => ({ value: w.id, label: w.name })) }, ...(seesAll() ? [{ key: 'workshop_id', label: 'All workshops', options: S.workshops.map((w) => ({ value: w.id, label: w.name })) }] : [])],
    columns: [
      { key: 'dc_no', label: 'DC no', sk: 'dc_no', render: (r) => h('span', { class: 'cell-main mono' }, r.dc_no) },
      { key: 'store_id', label: 'From store', value: (r) => storeName(r.store_id) },
      { key: 'mrf', label: 'MRF', value: (r) => r.mrfs?.mrf_no || '' }, { key: 'jc', label: 'Job card', value: (r) => r.job_cards?.jc_no || r.consumable_jcs?.cjc_no || (r.job_card_id ? '' : r.mrfs?.mrf_type === 'combined' ? 'Combined' : 'Facility') },
      { key: 'reg', label: 'Vehicle', value: (r) => vehicleById(r.job_cards?.vehicle_id)?.reg_no || '' },
      ...(seesAll() ? [{ key: 'workshop_id', label: 'Workshop', value: (r) => wsName(r.workshop_id) }] : []),
      { key: 'pending', label: 'Lines pending', num: true, value: (r) => r.dc_lines.filter((l) => l.ack_status === 'pending').length, render: (r) => { const n = r.dc_lines.filter((l) => l.ack_status === 'pending').length; return r.status === 'issued' ? badge(`${n} of ${r.dc_lines.length}`, 'warn', true) : `${r.dc_lines.length}`; } },
      { key: 'amount', label: 'Value', num: true, value: (r) => r.dc_lines.reduce((a, l) => a + Number(l.amount), 0), render: (r) => fmtMoney(r.dc_lines.reduce((a, l) => a + Number(l.amount), 0)) },
      { key: 'status', label: 'Status', render: (r) => statusBadge('dc', r.status) },
      { key: 'issued_at', label: 'Issued', sk: 'issued_at', render: (r) => fmtDateTime(r.issued_at) },
    ],
    server: { async fetch({ from, to, q, sort, filters }) {
      let qy = sb.from('delivery_challans').select(embed).neq('status', 'draft');
      const ws = mineWs() || filters.workshop_id; if (ws) qy = eqCol(qy, 'workshop_id', ws); if (filters.store_id) qy = eqCol(qy, 'store_id', filters.store_id);
      if (cur !== 'all') qy = qy.eq('status', cur);
      if (DATED.has(cur)) qy = rb.apply(qy, 'issued_at');
      { const ids = await searchIds('dc', q); if (ids && !ids.length) return []; if (ids) qy = qy.in('id', ids); }
      return run(orderBy(qy, sort, 'issued_at').range(from, to));
    } },
    isFiltered: () => DATED.has(cur),
    onRowClick: (r) => navigate(`/receipts/${r.id}`),
    empty: { icon: 'packagePlus', title: 'Nothing to receive', text: 'Materials issued by stores against your MRFs appear here.' },
  });
  async function counts() {
    let qy = sb.from('delivery_challans').select('id', { count: 'exact', head: true }).eq('status', 'issued'); if (mineWs()) qy = eqCol(qy, 'workshop_id', mineWs());
    try { tabs.setCounts({ issued: await countOf(qy) }); } catch { /* ignore */ }
  }
  async function load() { await Promise.all([tbl.reload(), counts()]); }
  sync();
  root.append(pageHead({ title: 'Receive Materials', sub: 'Acknowledge every product: consume it on the job card, keep it in workshop stock, or queue it for return.' }), h('div', { class: 'card' }, h('div', { style: { padding: '0 12px' } }, tabs), rb.el, tbl.el));
  await Promise.all([tbl.reset(), counts()]);
  return { el: root, refresh: load };
}

export async function detail(ctx) {
  const id = ctx.params.id; const root = h('div'); const view = { el: root, isForm: false };
  let d, lines, mrf, jc, cjc, mrfLines = []; let canAck = false; let lockMsg = null;

  async function load() {
    d = await run(sb.from('delivery_challans').select('*').eq('id', id).maybeSingle()); if (!d || d.status === 'draft') throw new Error('Delivery challan not found.');
    [lines, mrf, jc, mrfLines] = await Promise.all([run(sb.from('dc_lines').select('*').eq('dc_id', id).order('line_no')), run(sb.from('mrfs').select('*').eq('id', d.mrf_id).maybeSingle()), (d.job_card_id ? run(sb.from('job_cards').select('*').eq('id', d.job_card_id).maybeSingle()) : Promise.resolve(null)), run(sb.from('mrf_lines').select('*, job_cards(jc_no, status, vehicle_id)').eq('mrf_id', d.mrf_id))]);
    cjc = d.cjc_id ? await run(sb.from('consumable_jcs').select('*').eq('id', d.cjc_id).maybeSingle()) : null;
  }
  async function acquire() {
    canAck = false; lockMsg = null;
    if (!(isWs() && isMyWs(d.workshop_id) && d.status === 'issued' && (d.cjc_id ? cjc?.status === 'open' : (!d.job_card_id || jc?.status === 'open')))) return;
    const r = await lockDoc('dc_ack', id); if (r.ok) canAck = true; else lockMsg = `${r.holder} is acknowledging this challan right now.`;
  }
  async function reloadAll() { const had = canAck; await load(); await acquire(); if (had && !canAck) await unlockDoc('dc_ack', id); draw(); }

  function drawOs() {
    root.replaceChildren(); view.isForm = false; ctx.setTitle(d.dc_no, wsName(d.workshop_id));
    const acts = [btn('Print', { cls: 'sm', icon: 'printer', onClick: () => printPreview(d.dc_no, dcPrintHtml(d, lines, mrf, jc, cjc)) })];
    if (canAck) acts.push(btn('Reject all', { cls: 'danger ghost', icon: 'xCircle', onClick: act(rejectAll) }), btn('Accept all', { cls: 'success', icon: 'checkCircle', onClick: act(acceptAll) }));
    if (isAdmin() && d.status === 'acknowledged' && (d.cjc_id ? cjc?.status === 'open' : jc?.status === 'open')) acts.push(btn('Void stock lines & reopen DC', { cls: 'danger ghost sm', icon: 'undo', onClick: act(undoAccept) }));
    const total = lines.reduce((a, l) => a + Number(l.amount), 0);
    root.append(
      h('div', { class: 'page-head' }, h('div', null, h('div', { class: 'row' }, h('h1', null, d.dc_no), badge('Outsourcing', 'purple', true), statusBadge('dc', d.status)), h('p', null, `${storeName(d.store_id)} → ${wsName(d.workshop_id)} · issued ${fmtDateTime(d.issued_at)}`)), h('div', { class: 'actions' }, acts)),
      lockMsg ? h('div', { class: 'mb' }, banner('warn', lockMsg)) : null,
      canAck ? h('div', { class: 'mb' }, banner('info', 'Check the delivery against the reference below. Accept ALL items - they are consumed on the outsourcing job card automatically and locked - or reject ALL items with a reason so the store can correct and re-send.')) : null,
      d.status === 'acknowledged' ? h('div', { class: 'mb' }, banner('ok', 'Accepted - all items were consumed on the job card and are locked.', 'lock')) : null,
      d.status === 'issued' && (d.cjc_id ? cjc?.status !== 'open' : jc?.status !== 'open') ? h('div', { class: 'mb' }, banner('warn', 'The job card is no longer open, so this delivery cannot be accepted.')) : null,
      card({ title: 'Reference', cls: 'mb', body: kv([['Request', mrf ? h('a', { href: `#/mrfs/${mrf.id}` }, mrf.mrf_no) : null], [cjc ? 'Spare job card' : 'Outsourcing job card', cjc ? h('a', { href: `#/sjc/${cjc.id}` }, cjc.cjc_no) : jc ? h('a', { href: `#/ojc/${jc.id}` }, jc.jc_no) : null], ['Vehicle', vehicleById(jc?.vehicle_id)?.reg_no], ['Reference Number', d.ref_number || d.ref_details || '—'], ['Reference Vendor', d.ref_vendor || '—'], ['Remarks', d.remarks || '—'], ['Receiver name', d.receiver_name || '—'], ...(d.osr_po_no || d.osr_ref_no ? [['DC PO number', d.osr_po_no || '—'], ['OSR reference number', d.osr_ref_no || '—']] : []), ['Issued', `${fmtDateTime(d.issued_at)} by ${userName(d.issued_by)}`]]) }),
      card({ title: 'Items delivered', cls: 'mb', flush: true, body: h('table', { class: 'dt stack' }, h('thead', null, h('tr', null, ['#', 'Item', 'Qty', 'Rate', 'Amount'].map((x) => h('th', null, x)))),
        h('tbody', null, lines.map((l) => { const p = productById(l.product_id); return h('tr', null, h('td', null, l.line_no), h('td', null, h('div', { class: 'cell-main' }, p?.description || '?'), h('div', { class: 'cell-sub' }, p?.item_code || '')), h('td', null, `${fmtNum(l.qty)} ${(l.loose ? p?.base_uom : p?.uom) || ''}${l.loose ? ' (loose)' : ''}`), h('td', null, fmtMoney(l.rate)), h('td', null, fmtMoney(l.amount))); }),
          h('tr', null, h('td', { colspan: 4, style: { fontWeight: 600 } }, 'Total value'), h('td', { style: { fontWeight: 600 } }, fmtMoney(total))))) }));
  }
  async function acceptAll() {
    if (!(await confirmBox({ title: 'Accept all items?', message: `${lines.length} line(s) will be consumed on the job card immediately. They cannot be edited afterwards.`, confirmText: 'Accept all', tone: 'success' }))) return;
    await rpc('os_dc_accept', { p_dc: id }); toast('Delivery accepted - items added to the job card'); await reloadAll();
  }
  async function rejectAll() {
    const r = await promptBox({ title: 'Reject the whole delivery', message: 'Nothing is consumed. The store gets your reason and can correct and re-send the same challan.', label: 'Reason', confirmText: 'Reject all', tone: 'danger' });
    if (!r) return; await unlockDoc('dc_ack', id); canAck = false; await rpc('os_dc_reject', { p_dc: id, p_reason: r }); toast('Delivery rejected - the store has been informed', 'warn'); navigate(`/mrfs/${d.mrf_id}`);
  }
  async function returnForCorrection() {
    const r = await promptBox({ title: 'Return this challan to the store for correction', message: 'Use this when the challan itself is wrong (wrong item, quantity, rate...). Nothing is received. The store gets your reason, the stock goes back to the store, and the store corrects and issues the challan again.', label: 'What is wrong?', confirmText: 'Return to store', tone: 'danger' });
    if (!r) return; await unlockDoc('dc_ack', id); canAck = false; await rpc('dc_return_for_correction', { p_dc: id, p_reason: r }); toast('Returned to the store for correction', 'warn'); navigate('/receipts');
  }
  async function undoAccept() {
    const r = await promptBox({ title: 'Undo acceptance', message: 'Step 2 of the outsourcing void: the stock lines taken from this challan are VOIDED on the job card (shown struck through, excluded from costing, kept in reports) and the workshop receipt is reversed. The challan returns to "issued" and shows again in Receive Materials, where the workshop can accept it again or reject it (it then goes back to the store as "returned for correction"). Step 1 was reopening the job card.', label: 'Reason', confirmText: 'Undo acceptance', tone: 'danger' });
    if (!r) return; await rpc('os_dc_unaccept', { p_dc: id, p_reason: r }); toast('Acceptance undone', 'warn'); await reloadAll();
  }

  function draw() {
    if (mrf?.mrf_type === 'outsourcing') return drawOs();
    root.replaceChildren(); view.isForm = canAck; const comb = mrf?.mrf_type === 'combined'; const fac = !d.job_card_id && !comb; ctx.setTitle(d.dc_no, wsName(d.workshop_id));
    const pending = lines.filter((l) => l.ack_status === 'pending');
    const facOuter = fac;
    const tgtOf = (l) => mrfLines.find((x) => x.id === l.mrf_line_id)?.job_cards || null;
    const forcedLine = (l) => comb && l.ack_status === 'pending' && !(tgtOf(l)?.status === 'open');   // Combined MRF line whose job card is no longer open -> workshop stock
    const forced = lines.filter(forcedLine);
    const cards = lines.map((l) => {
      const fac = comb ? !(tgtOf(l)?.status === 'open') : facOuter; const tgt = tgtOf(l);
      const p = productById(l.product_id); const done = l.ack_status === 'acknowledged';
      const stockI = inp({ type: 'number', min: '0', step: p?.allow_decimal ? 'any' : '1', value: 0, style: { width: '110px' } });
      const retI = inp({ type: 'number', min: '0', step: p?.allow_decimal ? 'any' : '1', value: 0, style: { width: '110px' } });
      const ml = mrfLines.find((x) => x.id === l.mrf_line_id);
      const cons = h('b', null, fmtNum(l.qty));
      const upd = () => { const c = round(Number(l.qty) - (fac ? 0 : num(stockI.value)) - num(retI.value), 3); cons.textContent = fmtNum(c); cons.style.color = c < 0 ? 'var(--danger)' : ''; };
      stockI.oninput = retI.oninput = upd;
      const ackBtn = btn('Acknowledge', { cls: 'primary sm', icon: 'check', onClick: act(async () => {
        const r = num(retI.value), s = fac ? Number(l.qty) - r : num(stockI.value);
        if (s < 0 || r < 0 || s + r > Number(l.qty)) throw new Error(`Stock + return cannot exceed the issued quantity (${fmtNum(l.qty)})`);
        if (comb && fac && !(await confirmBox({ title: 'Job card already completed', message: `Job card ${tgt?.jc_no || ''} is no longer open, so this item CANNOT go into it. ${fmtNum(Number(l.qty) - r)} x ${p?.description} will be added to your WORKSHOP STOCK instead.`, confirmText: 'Receive into workshop stock', tone: 'danger' }))) return;
        await rpc('dc_ack_line', { p_line: l.id, p_stock: s, p_return: r }); toast(comb && fac ? `${p.item_code} received into workshop stock (job card completed)` : `${p.item_code} acknowledged`, comb && fac ? 'warn' : 'ok'); await reloadAll();
      }) });
      return h('div', { class: 'card', style: { boxShadow: 'none', borderColor: done ? 'var(--border)' : 'var(--warn)' } },
        h('div', { class: 'card-body' }, h('div', { class: 'row between' },
          h('div', null, h('div', { class: 'bold' }, p?.description), h('div', { class: 'small muted' }, `${p?.item_code}${p?.part_no ? ' · Part ' + p.part_no : ''}`), h('div', { class: 'small', style: { marginTop: '4px' } }, h('span', { class: 'muted' }, 'Against request: '), ml ? h('b', null, ml.item_text) : '—', ml ? h('span', { class: 'muted' }, ` · Requested qty ${fmtNum(ml.qty)}`) : null), comb && tgt ? h('div', { class: 'small', style: { marginTop: '4px' } }, h('span', { class: 'muted' }, 'For job card: '), h('a', { href: `#/jobcards/${ml.job_card_id}`, class: 'mono bold' }, tgt.jc_no), tgt.status !== 'open' && !done ? badge('Completed', 'danger', true) : null) : null),
          h('div', { class: 'row' }, h('span', { class: 'badge b-info plain' }, `Issued ${fmtNum(l.qty)} ${l.loose ? p?.base_uom : p?.uom}${l.loose ? ' (loose)' : ''}`), h('span', { class: 'small' }, 'Rate ', h('b', null, fmtMoney(l.rate)), ' · Amount ', h('b', null, fmtMoney(l.amount))), Number(p?.pack_qty) > 1 && !l.loose ? h('span', { class: 'small muted' }, `= ${fmtNum(l.base_qty)} ${p.base_uom}`) : null, done ? badge('Acknowledged', 'ok', true) : null)),
          done ? h('div', { class: 'row mt gap-lg small' }, h('span', null, (fac && !comb) ? null : 'Consumed on job card: ', (fac && !comb) ? null : h('b', null, fmtNum(l.ack_consume))), h('span', null, 'To workshop stock: ', h('b', null, fmtNum(l.ack_stock))), h('span', null, 'Queued for return: ', h('b', null, fmtNum(l.ack_return))), h('span', { class: 'muted' }, fmtDateTime(l.acked_at)))
            : canAck ? h('div', { class: 'mt' }, comb && fac ? h('div', { style: { background: 'var(--danger-bg, #fee2e2)', color: 'var(--danger, #b91c1c)', border: '1px solid var(--danger, #b91c1c)', borderRadius: '8px', padding: '8px 12px', marginBottom: '10px', fontWeight: 600 } }, `Job card ${tgt?.jc_no || ''} is already completed - this item will go to WORKSHOP STOCK, not to the job card.`) : null, h('div', { class: 'row', style: { alignItems: 'flex-end', gap: '16px' } },
              fac ? null : h('div', { class: 'field' }, h('label', null, `Keep in workshop stock (${l.loose ? p?.base_uom : p?.uom})`), stockI), h('div', { class: 'field' }, h('label', null, `Send to return queue (${l.loose ? p?.base_uom : p?.uom})`), retI),
              h('div', { class: 'field' }, h('label', null, fac ? 'Added to workshop stock (automatic)' : `Consumed on job card${comb && tgt ? ' ' + tgt.jc_no : ''} (automatic)`), h('div', { style: { height: '40px', display: 'flex', alignItems: 'center', fontSize: '16px' } }, cons, h('span', { class: 'muted', style: { marginLeft: '6px' } }, p?.uom))), h('div', { class: 'grow' }), ackBtn))
            : h('div', { class: 'mt small muted' }, 'Waiting for acknowledgement')));
    });
    const acts = [btn('Print', { cls: 'sm', icon: 'printer', onClick: () => printPreview(d.dc_no, dcPrintHtml(d, lines, mrf, jc)) })];
    if (canAck && d.status === 'issued' && !lines.some((l) => l.ack_status === 'acknowledged')) acts.push(btn('Return to store for correction', { cls: 'danger ghost sm', icon: 'undo', onClick: act(returnForCorrection) }));
    if (canAck && pending.length > 1) acts.push(btn(fac ? 'Receive all into stock' : comb ? 'Receive all remaining' : 'Consume all remaining', { cls: 'sm', icon: 'checkCircle', onClick: act(async () => {
      if (!(await confirmBox({ title: fac ? 'Receive everything into workshop stock?' : 'Acknowledge everything as consumed?', message: fac ? `${pending.length} remaining line(s) will be added to workshop stock.` : comb ? `${pending.length} remaining line(s) will go into their job cards.${forced.length ? ' ' + forced.length + ' line(s) belong to completed job cards and will go to WORKSHOP STOCK instead.' : ''}` : `${pending.length} remaining line(s) will be fully consumed on job card ${jc.jc_no}. If you want to keep stock or return some, use the per-line boxes instead.`, confirmText: 'Consume all', tone: 'success' }))) return;
      for (const l of pending) await rpc('dc_ack_line', { p_line: l.id, p_stock: 0, p_return: 0 }); toast('All lines acknowledged'); await reloadAll();
    }) }));
    root.append(
      h('div', { class: 'page-head' }, h('div', null, h('div', { class: 'row' }, h('h1', null, d.dc_no), statusBadge('dc', d.status)), h('p', null, `${storeName(d.store_id)} → ${wsName(d.workshop_id)} · issued ${fmtDateTime(d.issued_at)}`)), h('div', { class: 'actions' }, acts)),
      lockMsg ? h('div', { class: 'mb' }, banner('warn', lockMsg)) : null,
      h('div', { class: 'mb' }, h('div', { class: 'row between card', style: { padding: '12px 18px', alignItems: 'center' } }, h('div', { class: 'muted' }, `${lines.length} item line(s) on this challan`), h('div', { style: { fontSize: '18px' } }, 'DC total value: ', h('b', null, fmtMoney(lines.reduce((a, l) => a + Number(l.amount || 0), 0)))))),
      d.status === 'reversed' ? h('div', { class: 'mb' }, banner('danger', `This challan was reversed by the store: ${d.reverse_reason || ''}`)) : null,
      d.status === 'issued' && d.job_card_id && jc?.status !== 'open' ? h('div', { class: 'mb' }, banner('warn', 'The job card is no longer open, so these items cannot be acknowledged.')) : null,
      comb && forced.length && canAck ? h('div', { class: 'mb' }, banner('danger', h('span', null, h('b', null, 'Attention: '), `${forced.length} item(s) on this challan were requested for job cards that are already completed (${[...new Set(forced.map((l) => tgtOf(l)?.jc_no))].join(', ')}). They cannot be added to those job cards - they will be received into your WORKSHOP STOCK instead.`))) : null,
      canAck ? h('div', { class: 'mb' }, banner('info', comb ? 'Combined request: each item goes straight into the job card it was requested for. Whatever you do not keep in stock or return is added to that job card as consumption.' : fac ? 'Facility request: everything you receive goes straight into workshop stock, except what you send to the return queue.' : 'Quantities are in the issue unit. Whatever you do not keep in stock or return is added automatically to the job card as consumption.')) : null,
      card({ title: 'Reference', cls: 'mb', body: kv([['MRF', mrf ? h('a', { href: `#/mrfs/${mrf.id}` }, mrf.mrf_no) : null], [comb ? 'Type' : fac ? 'Type' : 'Job card', jc ? h('a', { href: `#/jobcards/${jc.id}` }, jc.jc_no) : comb ? 'Combined MRF (several job cards)' : 'Facility MRF (workshop stock)'], ['Vehicle', vehicleById(jc?.vehicle_id)?.reg_no], ['Issued by', userName(d.issued_by)], ['Receiver name', d.receiver_name || '—'], ['Remarks', d.remarks]]) }),
      h('div', { class: 'col' }, cards));
  }
  await load(); await acquire(); draw();
  view.destroy = async () => { if (canAck) await unlockDoc('dc_ack', id); };
  view.refresh = async () => { if (canAck || document.querySelector('.overlay')) return; await load(); draw(); };
  return view;
}
