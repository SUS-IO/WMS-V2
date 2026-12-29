// Workshop Head approval / hold and store closure-request blocks, shared by the workshop and store MRF screens.
import { sb, rpc, setting, isWH, isManager, isStore, myWorkshopId, myStoreId, userName, isMyWs, isMyStore } from '../core/api.js';
import { h, btn, act, toast, banner, promptBox, card, badge } from '../core/ui.js';
import { fmtDateTime, ROLE_LABEL } from '../core/format.js';

const KIND = { requested: ['Approval requested', 'info'], hold: ['Put on hold', 'danger'], justification: ['Justification', 'warn'], release: ['Released', 'ok'], approved: ['Approved', 'ok'] };
/** full history of approval requests, holds, justifications and releases - the same list is shown to the Workshop Head, the workshop and the store */
export function holdThread(mrfId, lines = []) {
  const box = h('div');
  (async () => {
    try {
      const { data, error } = await sb.from('mrf_hold_notes').select('*').eq('mrf_id', mrfId).order('id'); if (error || !data?.length) return;
      const item = (id) => { const l = (lines || []).find((x) => x.id === id); return l ? l.item_text : ''; };
      box.append(card({ title: 'Approval & hold history', cls: 'mb', body: h('div', { class: 'col', style: { gap: '10px' } }, data.map((n) => h('div', { style: { borderLeft: '3px solid var(--border)', paddingLeft: '10px' } },
        h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } }, badge((KIND[n.kind] || [n.kind, 'muted'])[0], (KIND[n.kind] || [0, 'muted'])[1], true), n.line_id ? h('b', { class: 'small' }, `Item: ${item(n.line_id) || ''}`) : h('b', { class: 'small' }, 'Whole MRF'),
          h('span', { class: 'small muted' }, `${userName(n.by_user)}${n.by_role ? ' (' + (ROLE_LABEL[n.by_role] || n.by_role) + ')' : ''} · ${fmtDateTime(n.created_at)}`)),
        n.note ? h('div', { style: { marginTop: '2px', whiteSpace: 'pre-wrap' } }, n.note) : null))) }));
    } catch { /* history table not installed yet */ }
  })();
  return box;
}

/** returns an array of elements (banners / cards) describing the approval, hold and closure-request state of an MRF */
export function whBlocks(m, lines, reload) {
  const out = []; const open = m.status === 'sent';
  const mgr = isManager() && isMyWs(m.workshop_id);
  const justify = (line) => btn('Give justification', { cls: 'sm primary', onClick: act(async () => {
    const t = await promptBox({ title: 'Justification for the hold', message: 'Explain to the Workshop Head why these materials are needed. The Workshop Head is notified.', label: 'Justification', confirmText: 'Send' });
    if (!t) return; await rpc('mrf_hold_justify', { p_mrf: m.id, p_line: line ? line.id : null, p_text: t }); toast('Justification sent'); await reload();
  }) });
  if (open && m.wh_state === 'pending') out.push(h('div', { class: 'mb' }, banner('warn', h('span', null, h('b', null, 'Waiting for Workshop Head approval'), ` - requested by ${userName(m.wh_requested_by)} on ${fmtDateTime(m.wh_requested_at)}${m.wh_request_note ? ': ' + m.wh_request_note : ''}. Products cannot be issued until it is approved.`), 'clock')));
  if (m.wh_state === 'approved') out.push(h('div', { class: 'mb' }, banner('ok', h('span', null, h('b', null, 'Approved by Workshop Head'), ` ${fmtDateTime(m.wh_decided_at)}${m.wh_remarks ? ' - ' + m.wh_remarks : ''}`))));
  if (open && m.wh_hold) out.push(h('div', { class: 'mb' }, banner('danger', h('div', null, h('div', null, h('b', null, 'This MRF is on hold by the Workshop Head'), ` (${fmtDateTime(m.wh_held_at)}): ${m.wh_hold_remarks || ''}`), h('div', { class: 'small' }, 'Products cannot be issued against it until it is released.'),
    m.wh_hold_justification ? h('div', { class: 'small', style: { marginTop: '4px' } }, h('b', null, 'Justification: '), m.wh_hold_justification) : null, mgr ? h('div', { style: { marginTop: '8px' } }, justify(null)) : null), 'ban')));
  const held = (lines || []).filter((l) => l.wh_hold);
  if (open && held.length) out.push(card({ title: 'Items on hold by the Workshop Head', cls: 'mb', body: h('div', { class: 'col' }, held.map((l) => h('div', { class: 'row between', style: { gap: '12px', alignItems: 'flex-start' } },
    h('div', null, h('div', { class: 'bold' }, l.item_text), h('div', { class: 'small muted' }, `Held ${fmtDateTime(l.wh_held_at)}: ${l.wh_hold_remarks || ''}`), l.wh_hold_justification ? h('div', { class: 'small' }, h('b', null, 'Justification: '), l.wh_hold_justification) : null),
    mgr ? justify(l) : null))) }));
  if (m.cancelled_at) out.push(h('div', { class: 'mb' }, banner('danger', h('span', null, h('b', null, 'Cancelled by the Workshop Head'), ` (${userName(m.cancelled_by)}, ${fmtDateTime(m.cancelled_at)}): ${m.cancel_reason || ''}`))));
  out.push(holdThread(m.id, lines));
  if (open && isWH()) out.push(h('div', { class: 'mb' }, cancelBtn(m, reload)));
  if (open && m.close_req_state === 'requested') out.push(h('div', { class: 'mb' }, banner('warn', h('div', null, h('div', null, h('b', null, 'The store asks to close this MRF'), ` (${userName(m.close_req_by)}, ${fmtDateTime(m.close_req_at)}): ${m.close_req_reason || ''}`),
    mgr ? h('div', { class: 'row', style: { marginTop: '8px', gap: '8px' } },
      btn('Accept & close MRF', { cls: 'sm danger', onClick: act(async () => { await rpc('mrf_close_respond', { p_id: m.id, p_accept: true, p_note: null }); toast('MRF closed', 'warn'); await reload(); }) }),
      btn('Keep open', { cls: 'sm', onClick: act(async () => { const r = await promptBox({ title: 'Keep the MRF open', label: 'Reason', confirmText: 'Keep open' }); if (!r) return; await rpc('mrf_close_respond', { p_id: m.id, p_accept: false, p_note: r }); toast('Kept open'); await reload(); }) })) : null), 'inbox')));
  if (open && m.close_req_state === 'kept_open') out.push(h('div', { class: 'mb' }, banner('info', `Closure request declined by the workshop manager: ${m.close_req_response || ''}`)));
  return out;
}

/** Workshop Head: cancel an MRF (only while no challan has been issued) */
export function cancelBtn(m, after) {
  return btn('Cancel MRF', { cls: 'danger ghost', icon: 'ban', onClick: act(async () => {
    const t = await promptBox({ title: `Cancel ${m.mrf_no}`, message: 'The MRF is closed as "Cancelled" and the store and workshop manager are told. This works only while no delivery challan has been issued against it.', label: 'Reason for cancelling', confirmText: 'Cancel MRF', tone: 'danger' });
    if (!t) return; await rpc('wh_mrf_cancel', { p_id: m.id, p_reason: t }); toast('MRF cancelled', 'warn'); await after();
  }) });
}

/** the workshop manager can also ask the Workshop Head to approve an MRF that is waiting at the store */
export function workshopButtons(m, reload) {
  if (!(isManager() && isMyWs(m.workshop_id) && m.status === 'sent' && !['pending', 'approved'].includes(m.wh_state))) return [];
  return [btn('Ask Workshop Head to approve', { cls: 'sm', icon: 'shield', onClick: act(async () => {
    const t = await promptBox({ title: 'Ask the Workshop Head to approve this MRF', message: 'The store cannot issue products against this MRF until the Workshop Head approves it.', label: 'Note for the Workshop Head (optional)', confirmText: 'Send for approval', required: false });
    if (t === null) return; await rpc('mrf_request_approval', { p_id: m.id, p_note: t || null }); toast('Sent to the Workshop Head'); await reload();
  }) })];
}

/** extra store-side action buttons */
export function storeButtons(m, reload, dcs = []) {
  if (!(isStore() && isMyStore(m.store_id) && m.status === 'sent')) return [];
  const b = [];
  if (!['pending', 'approved'].includes(m.wh_state)) b.push(btn('Request Workshop Head approval', { cls: 'sm', icon: 'shield', onClick: act(async () => {
    const t = await promptBox({ title: 'Request Workshop Head approval', message: 'Products cannot be issued against this MRF until the Workshop Head approves it.', label: 'Note for the Workshop Head (optional)', confirmText: 'Request approval', required: false });
    if (t === null) return; await rpc('mrf_request_approval', { p_id: m.id, p_note: t || null }); toast('Approval requested'); await reload();
  }) }));
  const sc = setting('store_can_close_mrf', false); const canClose = (sc === true || sc === 'true') && m.mrf_type !== 'outsourcing' && dcs.some((d) => d.status === 'acknowledged') && !dcs.some((d) => d.status === 'issued');
  if (canClose) b.push(btn('Close MRF', { cls: 'sm danger', icon: 'ban', onClick: act(async () => {
    const t = await promptBox({ title: `Close ${m.mrf_no}`, message: 'All issued challans are acknowledged by the workshop. Closing stops any further issue against this MRF.', label: 'Remarks (mandatory)', confirmText: 'Close MRF', tone: 'danger' });
    if (!t) return; await rpc('mrf_store_close', { p_id: m.id, p_reason: t }); toast('MRF closed', 'warn'); await reload();
  }) }));
  if (m.close_req_state !== 'requested' && !canClose) b.push(btn('Request closure', { cls: 'sm', icon: 'ban', onClick: act(async () => {
    const t = await promptBox({ title: 'Ask the workshop to close this MRF', message: 'The workshop manager decides whether to close it or keep it open.', label: 'Reason', confirmText: 'Send request' });
    if (!t) return; await rpc('mrf_close_request', { p_id: m.id, p_reason: t }); toast('Closure request sent'); await reload();
  }) }));
  return b;
}

/** small badges for lists: approval pending / approved / on hold / closure requested */
export function whTags(r) {
  if (r.cancelled_at) return h('div', { style: { marginTop: '3px' } }, badge('Cancelled', 'danger', true));
  if (r.status !== 'sent') return null;
  const t = [];
  if (r.wh_hold) t.push(badge('On hold', 'danger', true));
  if (r.wh_state === 'pending') t.push(badge('WH approval pending', 'warn', true));
  else if (r.wh_state === 'approved') t.push(badge('WH approved', 'success', true));
  if (r.close_req_state === 'requested') t.push(badge('Closure requested', 'warn', true));
  return t.length ? h('div', { style: { marginTop: '3px', display: 'flex', gap: '4px', flexWrap: 'wrap' } }, t) : null;
}
