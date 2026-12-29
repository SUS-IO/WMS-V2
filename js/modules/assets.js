// BOV / RC Bin: Asset Master, asset (and BOV vehicle) movement challans, asset scrap (patch 29)
import { sb, S, run, rpc, reload, fetchAll, isAdmin, isWs, isStore, isMyWs, isMyStore, myWorkshopId, myWorkshopIds, seesAll, wsName, storeName, userName, assetById, vehicleById, companyName, companyOptions, dropdown, wsModule, moduleName, MODULES, roleLabel } from '../core/api.js';
import { h, pageHead, card, btn, iconBtn, modal, field, inp, textarea, act, toast, badge, banner, kv, tabsBar, confirmBox, promptBox, sectionTitle, activeBadge } from '../core/ui.js';
import { selectBox, strOpts } from '../core/select.js';
import { dataTable } from '../core/table.js';
import { printPreview, docHeader, docFooter, box } from '../core/print.js';
import { fmtDate, fmtDateTime, esc } from '../core/format.js';
import { BUCKET, openPdf, uploadPdf, masterPdf } from '../core/pdffile.js';
import { bulkImport } from './masters.js';

const ASSET_MODULES = ['bov', 'rcbin'];
const typeLabel = (m) => (m === 'rcbin' ? 'Asset model' : 'Asset type');
const STATUS = { draft: ['Draft', 'muted'], sent: ['Waiting to be received', 'warn'], received: ['Received', 'ok'], sent_back: ['Sent back', 'danger'] };
const SCRAP_STATUS = { ...STATUS, sent: ['Waiting for the store', 'warn'], received: ['Accepted by store', 'ok'] };
const sBadge = (d) => { const [t, c] = (d.kind === 'scrap' ? SCRAP_STATUS : STATUS)[d.status] || [d.status, 'muted']; return badge(t, c, true); };
const assetBadge = (s) => (s === 'scrapped' ? badge('Scrapped', 'danger', true) : activeBadge(s === 'active'));
// modules this user works with: workshop users see their own, everybody else both
const myModules = () => (isWs() ? ASSET_MODULES.filter((m) => wsModule(myWorkshopId()) === m) : ASSET_MODULES);

/* =================================================================== ASSET MASTER */
export async function assets() {
  const canEdit = isAdmin(); const root = h('div'); const mods = myModules();
  if (!mods.length) { root.append(banner('info', 'Assets are used by the BOV and RC Bin modules only.')); return { el: root }; }
  let mod = mods[0]; const holder = h('div');
  let tbl;
  const rows = () => (S.assets || []).filter((a) => a.module === mod);
  function build() {
    tbl = dataTable({
      exportName: `${mod}-assets`, searchPlaceholder: 'Search asset ID, type, zone, workshop...', defaultSort: { key: 'asset_code', dir: 'asc' },
      rowClass: (r) => (r.status === 'active' ? '' : 'row-muted'),
      filters: [{ key: 'asset_type', label: `All ${typeLabel(mod).toLowerCase()}s` }, { key: 'workshop_id', label: 'All workshops', value: (r) => wsName(r.workshop_id) }, { key: 'status', label: 'All statuses' }, ...(mod === 'rcbin' ? [{ key: 'zone', label: 'All zones' }] : [])],
      columns: [
        { key: 'asset_code', label: 'Asset ID', render: (r) => h('span', { class: 'cell-main mono' }, r.asset_code) },
        { key: 'asset_type', label: typeLabel(mod) },
        ...(mod === 'rcbin' ? [{ key: 'company_id', label: 'Company', value: (r) => (r.company_id ? companyName(r.company_id) : '') }, { key: 'zone', label: 'Zone' }] : []),
        { key: 'workshop_id', label: 'Current workshop', value: (r) => wsName(r.workshop_id) },
        { key: 'status', label: 'Status', render: (r) => assetBadge(r.status) },
        { key: 'pdf_name', label: 'PDF', value: (r) => (r.pdf_path ? 'Yes' : ''), render: (r) => (r.pdf_path ? iconBtn('file', 'Open PDF', act(async (e) => { e?.stopPropagation?.(); await openPdf(r.pdf_path); })) : '—') },
        { key: 'act', label: '', sortable: false, exportable: false, render: (r) => (canEdit && r.status !== 'scrapped' ? h('div', { class: 'actions' }, iconBtn('edit', 'Edit', (e) => { e?.stopPropagation?.(); form(r); })) : null) },
      ],
      onRowClick: (r) => history(r),
      toolbar: canEdit ? [btn('Import Excel', { cls: 'sm', icon: 'upload', onClick: importDialog }), btn('New asset', { cls: 'primary sm', icon: 'plus', onClick: () => form() })] : [],
      empty: { icon: 'package', title: 'No assets yet', text: canEdit ? 'Add assets one by one or import them from Excel with their current workshop.' : 'The admin or controller adds assets.' },
    });
    tbl.setRows(rows()); holder.replaceChildren(tbl.el);
  }
  const load = async () => { await reload('assets'); tbl.setRows(rows()); };
  const wsOf = (m) => S.workshops.filter((w) => w.active && w.module === m);

  function form(a) {
    const edit = !!a; const d = a || { status: 'active' };
    const code = inp({ value: d.asset_code || '' });
    const type = selectBox({ options: strOpts([...new Set([...dropdown('asset_type', true, mod), ...(d.asset_type ? [d.asset_type] : [])])]), value: d.asset_type, placeholder: `Select ${typeLabel(mod).toLowerCase()}` });
    const company = selectBox({ options: companyOptions(true, d.company_id), value: d.company_id, placeholder: 'Select company' });
    const zone = inp({ value: d.zone || '', placeholder: 'e.g. Zone 5' });
    const ws = selectBox({ options: wsOf(mod).map((w) => ({ value: w.id, label: w.name })), value: d.workshop_id, placeholder: 'Select workshop', clearable: false });
    const status = selectBox({ options: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }], value: d.status, clearable: false });
    const pdf = masterPdf(d);
    const m = modal({
      title: edit ? `Edit ${a.asset_code}` : `New ${MODULES[mod]} asset`, size: 'md',
      content: h('div', { class: 'col' }, h('div', { class: 'form-grid' },
        field('Asset ID', code, { required: true }), field(typeLabel(mod), type, { required: true, hint: 'The list is kept in Dropdown Lists.' }),
        mod === 'rcbin' ? field('Company', company, { required: true }) : null, mod === 'rcbin' ? field('Zone', zone) : null,
        field(mod === 'bov' ? 'Home BOV workshop' : 'Current RC Bin workshop', ws, { required: true, hint: edit ? 'Once the asset has moved by challan, change this only with a challan.' : null }),
        field('Status', status, { required: true })), field('Attachment (PDF)', pdf.el)),
      foot: [btn('Cancel', { cls: '', onClick: () => m.close() }), btn('Save', { cls: 'primary', onClick: act(async () => {
        const row = { module: mod, asset_code: code.value.trim(), asset_type: type.getValue(), company_id: mod === 'rcbin' ? company.getValue() || null : null, zone: mod === 'rcbin' ? zone.value.trim() || null : null, workshop_id: ws.getValue(), status: status.getValue() };
        if (!row.asset_code) throw new Error('Asset ID is required');
        if (!row.asset_type) throw new Error(`Select the ${typeLabel(mod).toLowerCase()}`);
        if (mod === 'rcbin' && !row.company_id) throw new Error('Select the company');
        if (!row.workshop_id) throw new Error('Select the workshop where the asset is');
        Object.assign(row, await pdf.save());
        if (edit) await run(sb.from('assets').update(row).eq('id', a.id)); else await run(sb.from('assets').insert(row));
        await pdf.cleanup(); toast('Asset saved'); m.close(); await load();
      }) })],
    });
  }

  async function history(a) {
    const [lines, cards] = await Promise.all([
      run(sb.from('asset_dc_lines').select('*, asset_dcs(*)').eq('asset_id', a.id)),
      rpc('asset_cards', { p_asset: a.id }),
    ]);
    const moves = lines.map((l) => l.asset_dcs).filter(Boolean).sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)));
    const table = (head, body, none) => (body.length ? h('table', { class: 'dt' }, h('thead', null, h('tr', null, head.map((x) => h('th', null, x)))), h('tbody', null, body)) : h('div', { class: 'small muted' }, none));
    const m = modal({ title: `Asset ${a.asset_code}`, size: 'lg', content: h('div', { class: 'col' },
      kv([[typeLabel(a.module), a.asset_type], a.module === 'rcbin' ? ['Company', companyName(a.company_id)] : null, a.module === 'rcbin' ? ['Zone', a.zone || '—'] : null, ['Current workshop', wsName(a.workshop_id)], ['Status', assetBadge(a.status)]]),
      a.pdf_path ? h('div', null, btn(a.pdf_name || 'PDF', { cls: 'sm', icon: 'file', onClick: act(() => openPdf(a.pdf_path)) })) : null,
      sectionTitle('Movement'), table(['Challan', 'From', 'To', 'Status', 'Date'], moves.map((d) => h('tr', null, h('td', { class: 'mono' }, d.dc_no || 'Draft'), h('td', null, wsName(d.from_workshop)), h('td', null, d.kind === 'scrap' ? 'Scrap' : wsName(d.to_workshop)), h('td', null, sBadge(d)), h('td', null, fmtDateTime(d.sent_at || d.created_at)))), 'This asset has not moved.'),
      sectionTitle('Job cards'), table(['Card', 'Type', 'Workshop', 'Status', 'Opened'], cards.map((c) => h('tr', null, h('td', { class: 'mono' }, c.card_no), h('td', null, c.kind), h('td', null, c.workshop), h('td', null, c.status), h('td', null, fmtDate(c.opened_at)))), 'No job cards for this asset.')),
      foot: [btn('Close', { cls: '', onClick: () => m.close() })] });
  }

  function importDialog() {
    const rc = mod === 'rcbin'; const typeCol = rc ? 'asset_model' : 'asset_type'; const wsCol = rc ? 'current_workshop' : 'home_workshop';
    const low = (v) => String(v || '').trim().toLowerCase();
    bulkImport({
      title: `Import ${MODULES[mod]} assets from Excel`, file: `${mod}-assets-template`, table: 'assets', onDone: load,
      headers: ['asset_id', typeCol, ...(rc ? ['company', 'zone'] : []), wsCol, 'status'],
      sample: rc ? ['BIN-001', '1100 Ltr', 'Brand A Pvt Ltd', 'Zone 5', 'RC Bin Workshop', 'Active'] : ['M1', 'Hopper', 'BOV Workshop', 'Active'],
      notes: `${typeCol} must be in the ${typeLabel(mod).toLowerCase()} list (Dropdown Lists). ${wsCol} = where the asset is now, exactly as the workshop name. status: Active / Inactive (blank = Active).`,
      parse: (o) => {
        if (!o.asset_id) return null;
        const id = String(o.asset_id).trim(); const bad = (e) => ({ key: id, label: id, error: e });
        const type = dropdown('asset_type', true, mod).find((t) => low(t) === low(o[typeCol])); if (!type) return bad(`${typeCol} "${o[typeCol] || ''}" is not in the list`);
        const ws = wsOf(mod).find((w) => low(w.name) === low(o[wsCol])); if (!ws) return bad(`${MODULES[mod]} workshop "${o[wsCol] || ''}" not found`);
        const co = rc ? S.companies.find((c) => low(c.name) === low(o.company)) : null; if (rc && !co) return bad(`company "${o.company || ''}" not found`);
        const st = low(o.status) || 'active'; if (!['active', 'inactive'].includes(st)) return bad('status must be Active or Inactive');
        return { key: id, label: id, exists: rows().some((a) => low(a.asset_code) === low(id)), row: { module: mod, asset_code: id, asset_type: type, company_id: co?.id || null, zone: rc && o.zone ? String(o.zone).trim() : null, workshop_id: ws.id, status: st } };
      },
    });
  }

  const tabs = mods.length > 1 ? tabsBar({ active: mod, tabs: mods.map((m) => ({ key: m, label: `${MODULES[m]} assets` })), onChange: (k) => { mod = k; build(); } }) : null;
  root.append(pageHead({ title: 'Asset Master', sub: canEdit ? 'Add assets and set where each one is now. Later moves are made with a challan.' : 'Only the admin and controller can add or change assets.' }),
    h('div', { class: 'card' }, tabs ? h('div', { style: { padding: '0 12px' } }, tabs) : null, holder));
  await reload('assets'); build();
  return { el: root, refresh: load };
}

/* =================================================================== CHALLANS */
const dcTitle = (d) => (d.kind === 'scrap' ? 'Asset scrap challan' : 'Asset movement challan');

export function assetDcPrintHtml(d, lines) {
  return `${docHeader({ title: d.kind === 'scrap' ? 'Asset Scrap Challan' : 'Asset Movement Delivery Challan', no: d.dc_no, status: d.status === 'draft' ? 'Draft' : d.status.replace('_', ' ') })}
    <div class="grid3">
      ${box('From', `<div class="big">${esc(wsName(d.from_workshop))}</div>`)}
      ${box('To', `<div class="big">${esc(d.kind === 'scrap' ? storeName(d.store_id) : wsName(d.to_workshop))}</div>${d.receiver_name ? `Receiver: <b>${esc(d.receiver_name)}</b>` : ''}`)}
      ${box('Sent', d.sent_at ? `${esc(fmtDateTime(d.sent_at))}<br>${esc(userName(d.sent_by))}` : '—')}
    </div>
    ${d.remarks ? `<div class="note"><b>${d.kind === 'scrap' ? 'Reason' : 'Remarks'}:</b> ${esc(d.remarks)}</div>` : ''}
    <table><thead><tr><th style="width:8%">#</th><th style="width:26%">Asset ID / Vehicle</th><th>Details</th></tr></thead><tbody>
      ${lines.map((l) => `<tr><td>${l.line_no}</td><td>${esc(l.item_label)}${l.vehicle_id ? ' (vehicle)' : ''}</td><td>${esc(l.item_info || '')}</td></tr>`).join('')}</tbody></table>
    ${d.status === 'received' ? `<div class="note">${d.kind === 'scrap' ? 'Accepted' : 'Received'} on ${esc(fmtDateTime(d.decided_at))} by ${esc(userName(d.decided_by))}</div>` : ''}
    <div class="sig"><div>${esc(roleLabel('workshop_supervisor', d.from_workshop))}</div><div>${esc(roleLabel('workshop_manager', d.from_workshop))}</div><div>Carried by</div><div>${d.kind === 'scrap' ? 'Store' : 'Receiver'}</div></div>
    ${docFooter(S.profile.full_name)}`;
}

export function assetDcDialog(d, done, edit) {
  const lines = (d.asset_dc_lines || []).slice().sort((a, b) => a.line_no - b.line_no);
  const open = ['draft', 'sent_back'].includes(d.status);
  const sender = isWs() && isMyWs(d.from_workshop);
  const receiver = d.status === 'sent' && (d.kind === 'move' ? isWs() && isMyWs(d.to_workshop) : isStore() && isMyStore(d.store_id));
  const close = () => m.close();
  const finish = async (msg, tone) => { toast(msg, tone); close(); await done(); };
  const fileIn = h('input', { type: 'file', accept: 'application/pdf', style: { display: 'none' } });
  fileIn.onchange = act(async () => {
    const f = fileIn.files[0]; fileIn.value = ''; if (!f) return;
    const path = await uploadPdf(f, `${d.from_workshop}/${d.id}`);
    if (d.pdf_path) await sb.storage.from(BUCKET).remove([d.pdf_path]).catch(() => {});
    await rpc('adc_set_pdf', { p_id: d.id, p_path: path, p_name: f.name });
    d.pdf_path = path; d.pdf_name = f.name; drawPdf(); toast('PDF attached');
  });
  const pdfRow = h('div');
  const drawPdf = () => pdfRow.replaceChildren(d.pdf_path
    ? btn(d.pdf_name || 'Approval PDF', { cls: 'sm', icon: 'file', onClick: act(() => openPdf(d.pdf_path)) })
    : badge('PDF missing - required before sending', 'danger', true));
  drawPdf();
  const foot = [];
  if (sender && open) {
    foot.push(btn('Delete', { cls: 'danger ghost', onClick: act(async () => { if (!(await confirmBox({ title: 'Delete this challan?', tone: 'danger', confirmText: 'Delete' }))) return; await rpc('adc_delete', { p_id: d.id }); await finish('Challan deleted', 'warn'); }) }));
    if (edit) foot.push(btn('Edit', { icon: 'edit', onClick: () => { close(); edit(d); } }));
    if (d.kind === 'scrap') foot.push(btn(d.pdf_path ? 'Replace PDF' : 'Attach PDF', { icon: 'upload', onClick: () => fileIn.click() }));
    foot.push(btn(d.kind === 'scrap' ? 'Send to store' : 'Send', { cls: 'primary', onClick: act(async () => { const no = await rpc('adc_send', { p_id: d.id }); await finish(`Challan ${no} sent`); }) }));
  }
  if (receiver) foot.push(
    btn('Send back', { cls: 'danger ghost', onClick: act(async () => { const r = await promptBox({ title: 'Send this challan back', label: 'Reason', confirmText: 'Send back', tone: 'danger' }); if (!r) return; await rpc('adc_send_back', { p_id: d.id, p_reason: r }); await finish('Sent back', 'warn'); }) }),
    btn(d.kind === 'scrap' ? 'Accept scrap' : 'Receive', { cls: 'success', onClick: act(async () => {
      if (!(await confirmBox({ title: d.kind === 'scrap' ? 'Accept this scrap?' : 'Receive these items?', message: d.kind === 'scrap' ? 'The assets are marked as scrapped.' : `Their location changes to ${wsName(d.to_workshop)}.`, tone: 'success', confirmText: 'Yes' }))) return;
      await rpc('adc_receive', { p_id: d.id }); await reload('assets', 'vehicles'); await finish(d.kind === 'scrap' ? 'Scrap accepted' : 'Received');
    }) }));
  foot.push(btn('Print / PDF', { icon: 'printer', onClick: act(() => printPreview(d.dc_no || dcTitle(d), assetDcPrintHtml(d, lines))) }), btn('Close', { onClick: close }));
  const body = h('div', { class: 'col' },
    kv([['Challan', d.dc_no || 'Draft'], ['Status', sBadge(d)], ['From', wsName(d.from_workshop)], d.kind === 'scrap' ? ['Store', d.store_id ? storeName(d.store_id) : '—'] : ['To', wsName(d.to_workshop)], d.kind === 'move' ? ['Receiver name', d.receiver_name || '—'] : null,
      d.remarks ? [d.kind === 'scrap' ? 'Reason' : 'Remarks', d.remarks] : null, d.sent_at ? ['Sent', `${fmtDateTime(d.sent_at)} · ${userName(d.sent_by)}`] : null, d.decided_at ? ['Decision', `${fmtDateTime(d.decided_at)} · ${userName(d.decided_by)}`] : null]),
    d.status === 'sent_back' ? banner('danger', `Sent back: ${d.back_reason || ''}`) : null,
    d.kind === 'scrap' ? h('div', { class: 'row' }, h('b', null, 'Approval PDF:'), pdfRow) : null, fileIn,
    h('table', { class: 'lines' }, h('thead', null, h('tr', null, ['#', 'Asset / vehicle', 'Details'].map((x) => h('th', null, x)))), h('tbody', null, lines.map((l) => h('tr', null, h('td', null, l.line_no), h('td', null, h('span', { class: 'bold mono' }, l.item_label), l.vehicle_id ? h('span', { class: 'small muted' }, ' vehicle') : null), h('td', null, l.item_info || ''))))));
  const m = modal({ title: `${dcTitle(d)} ${d.dc_no || '(draft)'}`, size: 'lg', content: body, foot });
}

export const assetDcColumns = () => [
  { key: 'dc_no', label: 'Challan', render: (r) => h('span', { class: 'cell-main mono' }, r.dc_no || 'DRAFT') },
  { key: 'module', label: 'Module', value: (r) => moduleName(r.module) },
  { key: 'from_workshop', label: 'From', value: (r) => wsName(r.from_workshop) },
  { key: 'to', label: 'To', value: (r) => (r.kind === 'scrap' ? (r.store_id ? storeName(r.store_id) : '') : wsName(r.to_workshop)) },
  { key: 'items', label: 'Items', value: (r) => (r.asset_dc_lines || []).map((l) => l.item_label).join(', '), render: (r) => h('div', { style: { maxWidth: '260px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, (r.asset_dc_lines || []).map((l) => l.item_label).join(', ')) },
  { key: 'status', label: 'Status', value: (r) => (r.kind === 'scrap' ? SCRAP_STATUS : STATUS)[r.status]?.[0], render: sBadge },
  { key: 'created_at', label: 'Date', render: (r) => fmtDateTime(r.sent_at || r.created_at) },
];

export const loadAssetDcs = () => fetchAll(() => sb.from('asset_dcs').select('*, asset_dc_lines(*)').order('created_at', { ascending: false }));

/* ----- create / edit a challan ----- */
function dcForm(kind, d, done) {
  const mine = S.workshops.filter((w) => w.active && ASSET_MODULES.includes(w.module) && myWorkshopIds().includes(w.id));
  if (!mine.length) throw new Error('Only BOV and RC Bin users can raise an asset challan');
  let from = d?.from_workshop || (mine.find((w) => w.id === myWorkshopId()) || mine[0]).id;
  const picked = new Set((d?.asset_dc_lines || []).map((l) => (l.asset_id ? `a:${l.asset_id}` : `v:${l.vehicle_id}`)));
  const toBox = h('div'); let to = null; const list = h('div', { style: { maxHeight: '260px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: '8px' } });
  const q = inp({ placeholder: 'Search asset ID / vehicle...' }); const count = h('span', { class: 'badge b-info plain' });
  const items = () => [
    ...(S.assets || []).filter((a) => a.workshop_id === from && a.status !== 'scrapped' && (kind === 'scrap' || a.status === 'active')).map((a) => ({ key: `a:${a.id}`, label: a.asset_code, sub: [a.asset_type, a.zone].filter(Boolean).join(' · ') })),
    ...(wsModule(from) === 'bov' ? S.vehicles.filter((v) => v.module === 'bov' && v.active && v.home_workshop_id === from).map((v) => ({ key: `v:${v.id}`, label: v.reg_no, sub: ['Vehicle', v.fleet_no, v.make, v.model].filter(Boolean).join(' · ') })) : []),
  ];
  const drawList = () => {
    const f = q.value.trim().toLowerCase(); const all = items(); const shown = all.filter((x) => !f || `${x.label} ${x.sub}`.toLowerCase().includes(f));
    list.replaceChildren(...shown.map((x) => { const cb = h('input', { type: 'checkbox' }); cb.checked = picked.has(x.key); cb.onchange = () => { cb.checked ? picked.add(x.key) : picked.delete(x.key); count.textContent = `${picked.size} selected`; };
      return h('label', { class: 'row nowrap', style: { padding: '8px 12px', cursor: 'pointer', borderBottom: '1px solid var(--border)', gap: '10px' } }, cb, h('div', null, h('div', { class: 'bold' }, x.label), h('div', { class: 'small muted' }, x.sub))); }));
    if (!shown.length) list.appendChild(h('div', { class: 'small muted', style: { padding: '12px' } }, all.length ? 'No match' : `Nothing is located at ${wsName(from)}. The admin sets locations in the Asset Master.`));
    count.textContent = `${picked.size} selected`;
  };
  const drawTo = (val) => {
    const list2 = S.workshops.filter((w) => w.active && w.module === wsModule(from) && w.id !== from);
    to = selectBox({ options: list2.map((w) => ({ value: w.id, label: w.name })), value: list2.some((w) => w.id === val) ? val : null, placeholder: 'Select receiving workshop' }); toBox.replaceChildren(to);
  };
  const fromSel = selectBox({ options: mine.map((w) => ({ value: w.id, label: w.name })), value: from, clearable: false, disabled: !!d, onChange: (v) => { from = v; picked.clear(); if (kind === 'move') drawTo(null); drawList(); } });
  if (kind === 'move') drawTo(d?.to_workshop);
  const store = selectBox({ options: S.stores.filter((s) => s.active).map((s) => ({ value: s.id, label: s.name })), value: d?.store_id, placeholder: 'Store that accepts the scrap' });
  const receiver = inp({ value: d?.receiver_name || '', placeholder: 'Person who will receive' });
  const remarks = textarea({ value: d?.remarks || '', rows: 2 });
  q.oninput = drawList; drawList();
  const m = modal({ title: `${d ? 'Edit' : 'New'} ${kind === 'scrap' ? 'asset scrap challan' : 'movement challan'}`, size: 'lg',
    content: h('div', { class: 'col' },
      h('div', { class: 'form-grid' }, field('From workshop', fromSel, { required: true }),
        kind === 'move' ? field('To workshop', toBox, { required: true }) : field('Store', store, { required: true }),
        kind === 'move' ? field('Receiver name', receiver, { required: true }) : null),
      field('Items at this workshop', h('div', { class: 'col', style: { gap: '8px' } }, q, h('div', { class: 'row' }, h('div', { class: 'grow' }), count), list), { required: true }),
      field(kind === 'scrap' ? 'Reason for scrapping' : 'Remarks', remarks, kind === 'scrap' ? { required: true } : undefined),
      kind === 'scrap' ? h('div', { class: 'small muted' }, 'Attach the approval PDF after saving, then send it to the store.') : null),
    foot: [btn('Cancel', { cls: '', onClick: () => m.close() }), btn('Save', { cls: 'primary', onClick: act(async () => {
      if (!picked.size) throw new Error('Select at least one item');
      const ids = (p) => [...picked].filter((k) => k.startsWith(p)).map((k) => k.slice(2));
      const id = await rpc('adc_save', { p_id: d?.id || null, p_kind: kind, p_from: from, p_to: to?.getValue() || null, p_store: store.getValue() || null, p_receiver: receiver.value, p_remarks: remarks.value, p_assets: ids('a:'), p_vehicles: ids('v:') });
      m.close(); toast('Saved - check it and press Send'); await done(id);
    }) })] });
}

/* =================================================================== MOVEMENT PAGE */
export async function moves(ctx) {
  const root = h('div'); let cur = ctx.query.tab || 'all'; let dcs = [];
  const tbl = dataTable({ exportName: 'asset-challans', defaultSort: { key: 'created_at', dir: 'desc' }, searchPlaceholder: 'Search challan, asset, vehicle, workshop...', columns: assetDcColumns(), onRowClick: (r) => show(r), empty: { icon: 'truck', title: 'No challans here' } });
  const toReceive = (d) => d.kind === 'move' && d.status === 'sent' && isMyWs(d.to_workshop);
  const rowsFor = () => dcs.filter((d) => (cur === 'scrap' ? d.kind === 'scrap' : d.kind === 'move' && (cur !== 'receive' || toReceive(d))));
  const tabsH = h('div');
  const drawTabs = () => tabsH.replaceChildren(tabsBar({ active: cur, tabs: [{ key: 'all', label: 'Movements' }, ...(isWs() ? [{ key: 'receive', label: `To receive (${dcs.filter(toReceive).length})` }] : []), { key: 'scrap', label: 'Scrap' }], onChange: (k) => { cur = k; drawTabs(); tbl.setRows(rowsFor()); } }));
  const show = (d) => assetDcDialog(d, load, (x) => act(() => dcForm(x.kind, x, after))());
  async function load() { await reload('assets', 'vehicles'); dcs = await loadAssetDcs(); drawTabs(); tbl.setRows(rowsFor()); }
  async function after(id) { await load(); const d = dcs.find((x) => x.id === id); if (d) show(d); }
  const canRaise = isWs() && ASSET_MODULES.includes(wsModule(myWorkshopId()));
  root.append(pageHead({ title: 'Asset Movement', sub: 'The sending side raises the challan with the receiver name; the receiving side acknowledges it.',
    actions: canRaise ? [btn('Scrap assets', { cls: 'sm', icon: 'trash', onClick: act(() => dcForm('scrap', null, after)) }), btn('New movement', { cls: 'primary', icon: 'plus', onClick: act(() => dcForm('move', null, after)) })] : null }),
    h('div', { class: 'card' }, h('div', { style: { padding: '0 12px' } }, tabsH), tbl.el));
  await load();
  const want = ctx.query.dc && dcs.find((x) => x.id === ctx.query.dc);
  if (want) { if (want.kind === 'scrap') { cur = 'scrap'; drawTabs(); tbl.setRows(rowsFor()); } setTimeout(() => show(want), 50); }
  return { el: root, refresh: load };
}
