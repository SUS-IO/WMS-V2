// Job cards: list, detail/form, man-hours, spares, approval, print
import { attachmentsCard, pettyCashCard } from '../core/attach.js';
import { sb, S, run, rpc, fetchAll, isAdmin, isWs, isManager, myWorkshopId, wsById, wsName, storeName, productById, vehicleById, employeeById, userName, dropdown, vehicleOptions, lockDoc, unlockDoc, seesAll, isViewer, eqCol, myWorkshopIds, myStoreIds, pgArr, isMyWs, wsModule, mgrTitle, fcDue, fcText, assetById, assetOptions, unitLabel, setting, moduleName } from '../core/api.js';
import { h, icon, pageHead, card, btn, iconBtn, modal, field, inp, textarea, act, toast, statusBadge, badge, confirmBox, promptBox, banner, kv, sectionTitle, tabsBar, emptyState, errMsg } from '../core/ui.js';
import { selectBox, strOpts } from '../core/select.js';
import { dataTable } from '../core/table.js';
import { rangeBar, searchIds, orderBy, sortOf, countOf, MIN_SEARCH } from '../core/paged.js';
import { navigate, replacePath } from '../core/router.js';
import { autosaver } from '../core/autosave.js';
import { printPreview, docHeader, docFooter, box } from '../core/print.js';
import { sendBackNotes } from '../core/sendback.js';
import { wtPicker, wtHint, wtCheck, wtSave, wtCell, wtMandatory as wtM0 } from '../core/worktype.js';
import { fmtDateTime, fmtDate, fmtNum, fmtMoney, fmtQty, fmtDuration, toLocalInput, fromLocalInput, num, esc, round } from '../core/format.js';

const isBlankDraft = (j) => j.status === 'draft' && !j.vehicle_id && !j.asset_id && !(j.complaint || '').trim() && !j.complaint_type && !(j.cause || '').trim() && !(j.corrective || '').trim();

/* printable job card (also used by the Reports archive) */
export function jcPrintHtml(jc, d, manhours, spares, petty = []) {
    const v = vehicleById(d.vehicle_id) || {}; const a = assetById(d.asset_id);
    const readingsHtml = [v.has_odometer ? `<div><b>Odometer:</b> ${d.odometer ?? '______'} km</div>` : '', v.has_engine_hour ? `<div><b>Engine hour:</b> ${d.engine_hour ?? '______'}</div>` : '', v.has_aux_hour ? `<div><b>Aux hour:</b> ${d.aux_hour ?? '______'}</div>` : ''].join('');
    const live = manhours.filter((m) => !m.voided); const sp = spares.filter((s) => !s.voided);
    const blank = (n, c) => Array.from({ length: n }, () => `<tr class="blankrow">${'<td></td>'.repeat(c)}</tr>`).join('');
    const html = `${docHeader({ title: jc.jc_type === 'outsourcing' ? 'Outsourcing Job Card' : 'Job Card', no: jc.jc_no, status: jc.status === 'draft' ? 'Draft' : jc.status })}
      <div class="grid3">
        ${box('Workshop', `<div class="big">${esc(wsName(jc.workshop_id))}</div>${esc(wsById(jc.workshop_id)?.address || '')}`)}
        ${box(a && v.reg_no ? 'Vehicle / Asset' : a ? 'Asset' : 'Vehicle', `${v.reg_no ? `<div class="big">${esc(v.reg_no)}</div>${esc([v.fleet_no, v.make, v.model].filter(Boolean).join(' · '))}` : ''}${a ? `<div class="big">${esc(a.asset_code)}</div>${esc(a.asset_type)}` : ''}`)}
        ${box('Readings', readingsHtml || '—')}
      </div>
      <div class="grid3">
        ${box('Created', `${esc(jc.opened_at ? fmtDateTime(jc.opened_at) : fmtDateTime(new Date()))}<br>${esc(userName(jc.created_by))}`)}
        ${box('Complaint type', `<div class="big">${esc(d.complaint_type || '—')}</div>${wsModule(jc.workshop_id) !== 'workshop' ? `Job type: ${esc(d.job_type || '—')}` : ''}`)}
        ${box('Completed at', jc.completed_at ? esc(fmtDateTime(jc.completed_at)) : '<br>')}
      </div>
      ${v.home_workshop_id && v.home_workshop_id !== jc.workshop_id ? `<div class="note"><b>Home workshop:</b> ${esc(wsName(v.home_workshop_id))}</div>` : ''}
      <div class="write"><div class="wl">Complaint</div><div class="wb">${esc(d.complaint)}</div></div>
      <div class="write"><div class="wl">Cause</div><div class="wb ruled">${esc(d.cause || '')}</div></div>
      <div class="write"><div class="wl">Corrective action</div><div class="wb ruled">${esc(d.corrective || '')}</div></div>
      <table><thead><tr><th style="width:30%">Employee</th><th>Start</th><th>End</th><th class="num">Hours</th></tr></thead><tbody>
        ${live.map((m) => `<tr><td>${esc(employeeById(m.employee_id)?.name)}</td><td>${esc(fmtDateTime(m.start_ts))}</td><td>${esc(fmtDateTime(m.end_ts))}</td><td class="num">${fmtDuration(new Date(m.end_ts) - new Date(m.start_ts))}</td></tr>`).join('')}${blank(Math.max(4, 7 - live.length), 4)}</tbody></table>
      <table><thead><tr><th style="width:40%">Spare used</th><th>Item code</th><th class="num">Qty</th><th>Unit</th></tr></thead><tbody>
        ${sp.map((s) => { const p = productById(s.product_id); return `<tr><td>${esc(p?.description)}</td><td>${esc(p?.item_code)}</td><td class="num">${fmtNum(s.qty)}</td><td>${esc(p?.base_uom)}</td></tr>`; }).join('')}${blank(Math.max(4, 7 - sp.length), 4)}</tbody></table>
      ${petty.length ? `<table><thead><tr><th>Petty cash</th><th class="num">Amount</th></tr></thead><tbody>${petty.map((x) => `<tr><td>${esc(x.description)}</td><td class="num">${fmtMoney(x.amount)}</td></tr>`).join('')}<tr><td><b>Total</b></td><td class="num"><b>${fmtMoney(petty.reduce((a, x) => a + Number(x.amount), 0))}</b></td></tr></tbody></table>` : ''}
      <div class="sig"><div>Mechanic</div><div>Supervisor</div><div>${esc(mgrTitle(jc.workshop_id))}</div><div>Driver / Receiver</div></div>
      ${docFooter(S.profile.full_name)}`;
    return html;
}

/* =================================================================== LIST */
// Paged list: the database sends ONE page at a time. Open work (drafts / open / awaiting approval) is always shown in full;
// the history tabs (All, Finalized, Our vehicles elsewhere) use the From / To dates (default last 6 months).
export const listOutsourcing = (ctx) => list(ctx, 'outsourcing');
export async function list(ctx, kind = 'regular') {
  const OS = kind === 'outsourcing'; const base = OS ? '/ojc' : '/jobcards';
  const root = h('div'); let cur = ctx.query.tab || 'all';
  const DATED = new Set(['all', 'finalized', 'home']);
  const rb = rangeBar({ onApply: () => tbl.reset() });
  const sync = () => rb.show(DATED.has(cur), DATED.has(cur) ? '' : 'All items on this tab are shown, whatever their date.');
  const tabs = tabsBar({ active: cur, tabs: [
    { key: 'all', label: 'All' }, { key: 'draft', label: 'Pending drafts' }, { key: 'open', label: 'Open' },
    { key: 'completed', label: 'Awaiting approval' }, { key: 'finalized', label: 'Finalized' }, ...(isWs() ? [{ key: 'home', label: 'Our vehicles elsewhere' }] : [])], onChange: (k) => { cur = k; sync(); tbl.reset(); } });
  const columns = [
      { key: 'jc_no', label: OS ? 'Outsourcing job card' : 'Job card', sk: 'jc_no', render: (r) => h('span', { class: 'cell-main mono' }, r.jc_no || 'DRAFT') },
      { key: 'reg', label: 'Vehicle / asset', value: (r) => unitLabel(r), render: (r) => { const v = vehicleById(r.vehicle_id); if (r.asset_id) return h('div', null, h('div', { class: 'cell-main' }, unitLabel(r)), h('div', { class: 'cell-sub' }, assetById(r.asset_id)?.asset_type || '')); return v ? h('div', null, h('div', { class: 'cell-main' }, v.reg_no), h('div', { class: 'cell-sub' }, [v.fleet_no, v.make, v.model].filter(Boolean).join(' · '))) : '—'; } },
      ...(seesAll() ? [{ key: 'workshop_id', label: 'Workshop', value: (r) => wsName(r.workshop_id) }] : []),
      { key: 'complaint_type', label: 'Type' },
      { key: 'petty_total', label: 'Petty cash', num: true, render: (r) => (r.petty_total > 0 ? badge(fmtMoney(r.petty_total), 'warn', true) : '—') },
      { key: 'complaint', label: 'Complaint', render: (r) => h('div', { style: { maxWidth: '320px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }, title: r.complaint || '' }, r.complaint || '—') },
      { key: 'status', label: 'Status', render: (r) => statusBadge('jc', r.status) },
      { key: 'created_at', label: 'Created', sk: 'created_at', render: (r) => h('div', null, h('div', null, fmtDateTime(r.opened_at || r.created_at)), h('div', { class: 'cell-sub' }, userName(r.created_by))) },
      { key: 'completed_at', label: 'Completed', render: (r) => (r.completed_at ? fmtDateTime(r.completed_at) : '—') },
  ];
  const mineWs = () => (isWs() ? myWorkshopIds() : null);
  const tbl = dataTable({
    exportName: OS ? 'outsourcing-job-cards' : 'job-cards', defaultSort: { key: 'created_at', dir: 'desc' }, searchPlaceholder: 'Search job card no or vehicle (3+ letters)...', pageSize: 50,
    rowClass: (r) => (r.status === 'completed' ? 'row-warn' : ''),
    filters: [
      ...(seesAll() ? [{ key: 'workshop_id', label: 'All workshops', options: S.workshops.map((w) => ({ value: w.id, label: w.name })) }] : []),
      { key: 'complaint_type', label: 'All complaint types', options: strOpts(dropdown('complaint_type', false)) },
      { key: 'petty', label: 'Petty cash: all cards', options: [{ value: 'yes', label: 'With petty cash' }, { value: 'no', label: 'Without petty cash' }] },
    ],
    columns,
    server: { async fetch({ from, to, q, sort, filters }) {
      let qy;
      if (cur === 'home') {
        const r = rb.range(); const t = (q || '').trim();
        qy = sb.rpc('jc_home_list', { p_kind: kind, p_from: r?.from || null, p_to: r?.to || null, p_q: t.length >= MIN_SEARCH ? t : null });
      } else {
        qy = sb.from('job_cards').select('*').eq('jc_type', kind);
        const ws = mineWs() || filters.workshop_id; if (ws) qy = eqCol(qy, 'workshop_id', ws);
        if (cur !== 'all') qy = qy.eq('status', cur);
        if (DATED.has(cur)) qy = rb.apply(qy, 'created_at');
        { const ids = await searchIds('jc', q); if (ids && !ids.length) return []; if (ids) qy = qy.in('id', ids); }
      }
      if (filters.complaint_type) qy = qy.eq('complaint_type', filters.complaint_type);
      if (filters.petty === 'yes') qy = qy.gt('petty_total', 0); else if (filters.petty === 'no') qy = qy.eq('petty_total', 0);
      if (cur === 'home' && filters.workshop_id) qy = eqCol(qy, 'workshop_id', filters.workshop_id);
      return run(orderBy(qy, sortOf(sort, columns), 'created_at').range(from, to));
    } },
    isFiltered: () => DATED.has(cur),
    onRowClick: (r) => navigate(`${base}/${r.id}`),
    toolbar: isWs() ? [btn(OS ? 'New outsourcing job card' : 'New job card', { cls: 'primary sm', icon: 'plus', onClick: act(newJob) })] : [],
    empty: { icon: 'wrench', title: OS ? 'No outsourcing job cards' : 'No job cards', text: OS ? 'Create an outsourcing job card when work on a vehicle is done outside and materials are supplied by the store.' : 'Create a job card to start work on a vehicle.' },
  });
  async function newJob() {
    const r = await run(sb.from('job_cards').insert({ workshop_id: myWorkshopId(), jc_type: kind }).select('id').single());
    navigate(`${base}/${r.id}`);
  }
  // counts only for the small "working" tabs (history tabs are not counted - they can be huge)
  async function counts() {
    const c = {};
    await Promise.all(['draft', 'open', 'completed'].map(async (st) => {
      let qy = sb.from('job_cards').select('id', { count: 'exact', head: true }).eq('jc_type', kind).eq('status', st); if (mineWs()) qy = eqCol(qy, 'workshop_id', mineWs());
      try { c[st] = await countOf(qy); } catch { /* ignore */ }
    }));
    tabs.setCounts(c);
  }
  async function load() { await Promise.all([tbl.reload(), counts()]); }
  if (ctx.query.new && isWs()) { await newJob(); return { el: root }; }
  sync();
  root.append(pageHead({ title: OS ? 'Outsourcing Job Cards' : 'Job Cards', sub: seesAll() ? 'All workshops' : wsName(myWorkshopId()) + ' - drafts and open jobs stay here until finalized.' }),
    h('div', { class: 'card' }, h('div', { style: { padding: '0 12px' } }, tabs), rb.el, tbl.el));
  await Promise.all([tbl.reset(), counts()]);
  return { el: root, refresh: load };
}

/* =================================================================== DETAIL */
export async function detail(ctx) {
  const id = ctx.params.id; const root = h('div'); const view = { el: root, isForm: false };
  let jc, manhours = [], spares = [], mrfs = [], dcs = [];
  let canEdit = false; let lockMsg = null; let auto = null; let fields = null; let destroyed = false;

  async function load() {
    jc = await run(sb.from('job_cards').select('*').eq('id', id).maybeSingle());
    if (!jc) throw new Error('Job card not found or you do not have access to it.');
    [manhours, spares, mrfs, dcs] = await Promise.all([
      run(sb.from('jc_manhours').select('*').eq('job_card_id', id).order('start_ts')),
      run(sb.from('jc_spares').select('*').eq('job_card_id', id).order('created_at')),
      run(sb.from('mrfs').select('*').eq('job_card_id', id).order('created_at')),
      run(sb.from('delivery_challans').select('*').eq('job_card_id', id).order('created_at')),
    ]);
  }
  const editable = () => isWs() && isMyWs(jc.workshop_id) && ['draft', 'open'].includes(jc.status);

  async function acquire() {
    canEdit = false; lockMsg = null;
    if (!editable()) return;
    const r = await lockDoc('job_card', id);
    if (r.ok) canEdit = true; else lockMsg = `${r.holder} is editing this job card right now. You can view it, but not change it.`;
  }

  async function reloadAll() { if (auto) await auto.flush().catch(() => {}); const had = canEdit; await load(); await acquire(); if (had && !canEdit) await unlockDoc('job_card', id); draw(); }

  /* ----- collect + save ----- */
  const collect = () => {
    const v = fields.vehicle.getValue();
    const veh = vehicleById(v);
    return {
      vehicle_id: v, ...(fields.asset ? { asset_id: fields.asset.getValue() } : {}),
      odometer: veh?.has_odometer && fields.odo.value !== '' ? num(fields.odo.value) : null,
      engine_hour: veh?.has_engine_hour && fields.eh.value !== '' ? num(fields.eh.value) : null,
      aux_hour: veh?.has_aux_hour && fields.ah.value !== '' ? num(fields.ah.value) : null,
      complaint_type: fields.ctype.getValue(), ...(fields.jtype ? { job_type: fields.jtype.getValue() } : {}), complaint: fields.complaint.value, cause: fields.cause.value, corrective: fields.corrective.value,
    };
  };
  async function save() {
    if (!canEdit || !fields) return;
    const d = collect();
    if (jc.vehicle_frozen) { delete d.asset_id; delete d.vehicle_id; delete d.odometer; delete d.engine_hour; delete d.aux_hour; }
    await run(sb.from('job_cards').update(d).eq('id', id));
    Object.assign(jc, d);
  }

  function missingForOpen() {
    const d = collect(); const v = vehicleById(d.vehicle_id); const miss = [];
    const mod = wsModule(jc.workshop_id);
    if (mod === 'workshop' && !v) miss.push('vehicle');
    if (mod === 'bov' && !v && !d.asset_id) miss.push('vehicle or asset');
    if (mod === 'rcbin' && !d.asset_id) miss.push('asset');
    if (v?.has_odometer && d.odometer === null) miss.push('odometer reading');
    if (v?.has_engine_hour && d.engine_hour === null) miss.push('engine hour reading');
    if (v?.has_aux_hour && d.aux_hour === null) miss.push('auxiliary hour reading');
    if (!d.complaint_type && ctypeRequired()) miss.push('complaint type');
    if (!d.complaint.trim()) miss.push('complaint');
    return miss;
  }

  // BOV / RC Bin: what is mandatory is set by the admin (Settings)
  const modRule = (name) => { const m = wsModule(jc.workshop_id); return m === 'workshop' || setting(`${m}_${name}_mandatory`, true) !== false; };
  const ctypeRequired = () => modRule('complaint_type');

  /* ----- draw ----- */
  function draw() {
    root.replaceChildren();
    view.isForm = canEdit;
    ctx.setTitle(jc.jc_no || (jc.jc_type === 'outsourcing' ? 'New outsourcing job card' : 'New job card'), wsName(jc.workshop_id));
    auto = canEdit ? autosaver({ save }) : null;
    const dis = !canEdit;
    const frozen = jc.vehicle_frozen;

    const mod = wsModule(jc.workshop_id);
    const modVehicles = vehicleOptions(true).filter((o) => (vehicleById(o.value)?.module || 'workshop') === mod);
    const vehicleSel = selectBox({ options: modVehicles.concat(jc.vehicle_id && !modVehicles.find((o) => o.value === jc.vehicle_id) ? [{ value: jc.vehicle_id, label: vehicleById(jc.vehicle_id)?.reg_no || '?' }] : []), value: jc.vehicle_id, placeholder: 'Search vehicle by registration / fleet no...', disabled: dis || frozen, onChange: () => { readings(); auto?.trigger(); checkOpenCards(); } });
    const odo = inp({ type: 'number', step: '0.1', min: '0', value: jc.odometer ?? '', disabled: dis || frozen });
    const eh = inp({ type: 'number', step: '0.1', min: '0', value: jc.engine_hour ?? '', disabled: dis || frozen });
    const ah = inp({ type: 'number', step: '0.1', min: '0', value: jc.aux_hour ?? '', disabled: dis || frozen });
    const jtype = mod !== 'workshop' ? selectBox({ options: strOpts(dropdown('job_type', true, mod)), value: jc.job_type, placeholder: 'Select job type', disabled: dis, onChange: () => auto?.trigger() }) : null;
    const ctype = selectBox({ options: strOpts(dropdown('complaint_type', true, mod)), value: jc.complaint_type, placeholder: 'Select complaint type', disabled: dis, onChange: () => auto?.trigger() });
    const complaint = textarea({ value: jc.complaint || '', disabled: dis, placeholder: mod === 'workshop' ? 'What is wrong with the vehicle?' : 'What is wrong?', rows: 3 });
    const cause = textarea({ value: jc.cause || '', disabled: dis, placeholder: 'Root cause found (mandatory before the job card can be completed)', rows: 3 });
    const corrective = textarea({ value: jc.corrective || '', disabled: dis, placeholder: 'Work done to fix it (mandatory before the job card can be completed)', rows: 3 });
    let assetSel = null;
    if (mod !== 'workshop') {
      const list = assetOptions(mod); const cur = assetById(jc.asset_id);
      if (cur && !list.find((o) => o.value === cur.id)) list.push({ value: cur.id, label: cur.asset_code });
      assetSel = selectBox({ options: list, value: jc.asset_id, placeholder: 'Search asset ID...', disabled: dis || frozen, onChange: () => { drawAssetInfo(); auto?.trigger(); } });
    }
    const assetInfo = h('div');
    function drawAssetInfo() {
      const a = assetById(assetSel?.getValue());
      assetInfo.replaceChildren(...(a && a.workshop_id !== jc.workshop_id && ['draft', 'open'].includes(jc.status) ? [banner('info', `Asset ${a.asset_code} is located at ${wsName(a.workshop_id)}.`)] : []));
    }
    drawAssetInfo();
    fields = { vehicle: vehicleSel, asset: assetSel, odo, eh, ah, ctype, jtype, complaint, cause, corrective };
    [odo, eh, ah, complaint, cause, corrective].forEach((e) => e.addEventListener('input', () => auto?.trigger()));

    const readingsBox = h('div', { class: 'form-grid' });
    function readings() {
      const v = vehicleById(vehicleSel.getValue()); readingsBox.replaceChildren();
      if (!v) { if (mod === 'workshop') readingsBox.appendChild(h('div', { class: 'small muted full' }, 'Select a vehicle - the readings it needs will appear here.')); return; }
      if (fcDue(v) && ['draft', 'open'].includes(jc.status)) readingsBox.appendChild(h('div', { class: 'full' }, banner('warn', `${v.reg_no}: ${fcText(v)}`)));
      if (v.has_odometer) readingsBox.appendChild(field('Odometer (km)', odo, { required: true }));
      if (v.has_engine_hour) readingsBox.appendChild(field('Engine hour', eh, { required: true }));
      if (v.has_aux_hour) readingsBox.appendChild(field('Auxiliary hour', ah, { required: true }));
    }
    readings();
    const veh = vehicleById(jc.vehicle_id);
    let lastChecked = jc.vehicle_id;
    async function checkOpenCards() {
      const vid = vehicleSel.getValue(); if (!vid || vid === lastChecked || !canEdit || jc.status !== 'draft') return; lastChecked = vid;
      const v = vehicleById(vid); const hw = v?.home_workshop_id && v.home_workshop_id !== jc.workshop_id ? wsName(v.home_workshop_id) : null;
      let rows = []; try { rows = await rpc('vehicle_open_jobs', { p_vehicle: vid, p_exclude: id }) || []; } catch { /* information only */ }
      if (!rows.length && !hw) return;
      const m = modal({ title: `Information - ${v.reg_no}`, content: h('div', { class: 'col' },
        rows.length ? banner('warn', 'This vehicle already has an open card. You can still create this job card - this is only for your information.') : null,
        rows.length ? h('table', { class: 'dt' }, h('thead', null, h('tr', null, h('th', null, 'Card'), h('th', null, 'Workshop'), h('th', null, 'Status'), h('th', null, 'Opened'))),
          h('tbody', null, rows.map((r) => h('tr', null, h('td', null, `${r.card_no} (${r.kind})`), h('td', null, r.workshop), h('td', null, r.status === 'completed' ? 'Awaiting approval' : 'Open'), h('td', null, fmtDateTime(r.opened_at)))))) : null,
        hw ? banner('info', `Home workshop of this vehicle: ${hw}. Their users will be notified when this job card is created.`) : null),
        foot: [btn('OK, continue', { cls: 'primary', onClick: () => m.close() })] });
    }

    /* header */
    const steps = ['draft', 'open', 'completed', 'finalized']; const labels = ['Draft', 'Open', 'Awaiting approval', 'Finalized']; const at = steps.indexOf(jc.status);
    const stepper = h('div', { class: 'stepper' }, steps.flatMap((s, i) => [h('div', { class: `step ${i < at ? 'done' : i === at ? 'now' : ''}` }, h('span', { class: 'c' }, i < at ? '✓' : i + 1), labels[i]), i < steps.length - 1 ? h('span', { class: 'step-sep' }) : null]));

    const actions = [];
    actions.push(btn('Print', { cls: 'sm', icon: 'printer', onClick: act(doPrint) }));
    if (canEdit && jc.status === 'draft') {
      actions.push(btn('Delete draft', { cls: 'danger ghost sm', icon: 'trash', onClick: act(delDraft) }));
      actions.push(btn('Create job card', { cls: 'primary', icon: 'check', onClick: act(doOpen) }));
    }
    if (canEdit && jc.status === 'open') actions.push(btn('Complete job card', { cls: 'success', icon: 'checkCircle', onClick: act(doComplete) }));
    if (jc.status === 'completed' && isManager() && isMyWs(jc.workshop_id)) {
      actions.push(btn('Send back', { cls: 'sm', icon: 'undo', onClick: act(doSendBack) }), btn('Approve & finalize', { cls: 'success', icon: 'shield', onClick: act(doFinalize) }));
    }
    if (jc.status === 'finalized' && isAdmin()) actions.push(btn('Reverse finalization', { cls: 'danger ghost sm', icon: 'undo', onClick: act(doReverse) }));

    root.append(
      h('div', { class: 'page-head' },
        h('div', null, h('div', { class: 'row' }, h('h1', null, jc.jc_no || (jc.jc_type === 'outsourcing' ? 'New outsourcing job card' : 'New job card')), jc.jc_type === 'outsourcing' ? badge('Outsourcing', 'purple', true) : null, statusBadge('jc', jc.status)), h('p', null, unitLabel(jc) ? `${unitLabel(jc)} · ${wsName(jc.workshop_id)}` : wsName(jc.workshop_id))),
        h('div', { class: 'actions' }, auto ? auto.el : null, actions)),
      isWs() && !isMyWs(jc.workshop_id) ? h('div', { class: 'mb' }, banner('info', `View only - this job card belongs to ${wsName(jc.workshop_id)}. Your workshop is the home workshop of this vehicle.`, 'eye')) : null,
      veh?.home_workshop_id && veh.home_workshop_id !== jc.workshop_id ? h('div', { class: 'mb' }, banner('info', `Home workshop of this vehicle: ${wsName(veh.home_workshop_id)}`)) : null,
      lockMsg ? h('div', { class: 'mb' }, banner('warn', h('span', null, lockMsg, ' ', h('a', { href: '#', onClick: (e) => { e.preventDefault(); reloadAll(); } }, 'Try again')))) : null,
      jc.id && jc.status !== 'draft' ? sendBackNotes('job_card', jc.id, jc.status) : null,
      jc.status === 'completed' ? h('div', { class: 'mb' }, banner('warn', isManager() ? 'This job card is waiting for your approval. Once finalized it cannot be modified.' : 'Completed - waiting for the workshop manager to approve and finalize.')) : null,
      jc.status === 'finalized' ? h('div', { class: 'mb' }, banner('ok', `Finalized on ${fmtDateTime(jc.finalized_at)} by ${userName(jc.finalized_by)}. This record is locked.`, 'lock')) : null,
      frozen && canEdit ? h('div', { class: 'mb' }, banner('info', 'Vehicle details are frozen because a material request has been raised - the stores team has recorded them.', 'lock')) : null,
      h('div', { class: 'card mb' }, h('div', { class: 'card-body' }, stepper)),
      card({ title: mod === 'workshop' ? 'Vehicle & complaint' : mod === 'bov' ? 'Vehicle / asset & complaint' : 'Asset & complaint', cls: 'mb', body: h('div', { class: 'col', style: { gap: '14px' } },
        mod === 'bov' ? h('div', { class: 'small muted' }, 'Select a vehicle, an asset, or both.') : null,
        h('div', { class: 'form-grid' }, mod !== 'rcbin' ? field('Vehicle', vehicleSel, { required: mod === 'workshop', cls: 'span2' }) : null, assetSel ? field('Asset ID', assetSel, { required: mod === 'rcbin', cls: 'span2' }) : null, jtype ? field('Job type', jtype) : null, field('Complaint type', ctype, { required: ctypeRequired() })),
        assetInfo,
        readingsBox,
        h('div', { class: 'form-grid' }, field('Complaint', complaint, { required: true, cls: 'full' }), field('Cause', cause, { cls: 'full', required: true, hint: 'Mandatory to complete the job card.' }),
          field('Corrective action', corrective, { cls: 'full', hint: 'Optional while working, mandatory to complete the job card.' })),
        jc.status !== 'draft' ? kv([['Created by', `${userName(jc.created_by)}`], ['Created on', fmtDateTime(jc.opened_at)], jc.completed_at ? ['Completed at', fmtDateTime(jc.completed_at)] : null]) : h('div', { class: 'small muted' }, 'Created automatically with the date and time when you press "Create job card". Until then everything is saved as a draft.')) }),
    );
    if (jc.status === 'draft') {
      root.append(banner('info', 'Man-hours, spares and material requests can be added once the job card is created.'));
    } else {
      root.append(manhoursCard(), sparesCard(), jc.jc_type === 'outsourcing' ? outsourcingCard() : null, materialsCard());
    }
    const wsOwn = !isViewer() && isWs() && isMyWs(jc.workshop_id);   // only the workshop users of this card (never the administrator) add petty cash / attachments
    if (jc.status !== 'draft') root.append(pettyCashCard({ kind: 'job_card', cardId: jc.id, status: jc.status, canAdd: wsOwn }));
    root.append(attachmentsCard({ kind: 'job_card', cardId: jc.id, workshopId: jc.workshop_id, status: jc.status, canAdd: wsOwn }));
  }

  /* ----- sections ----- */
  function manhoursCard() {
    const live = manhours.filter((m) => !m.voided); const total = live.reduce((a, m) => a + (new Date(m.end_ts) - new Date(m.start_ts)), 0);
    const t = dataTable({
      exportName: 'manhours', hideToolbar: true, hideFooter: true, autoHeight: true, pageSize: 100, stack: true, rows: manhours,
      rowClass: (r) => (r.voided ? 'row-muted' : ''),
      columns: [
        { key: 'emp', label: 'Employee', value: (r) => employeeById(r.employee_id)?.name, render: (r) => h('div', null, h('div', { class: 'cell-main' }, employeeById(r.employee_id)?.name || '?'), h('div', { class: 'cell-sub' }, employeeById(r.employee_id)?.designation || '')) },
        { key: 'start_ts', label: 'Start', render: (r) => fmtDateTime(r.start_ts) }, { key: 'end_ts', label: 'End', render: (r) => fmtDateTime(r.end_ts) },
        { key: 'dur', label: 'Duration', value: (r) => new Date(r.end_ts) - new Date(r.start_ts), render: (r) => fmtDuration(new Date(r.end_ts) - new Date(r.start_ts)) },
        { key: 'x', label: '', sortable: false, render: (r) => r.voided ? badge('Voided', 'danger', true) : (canEdit ? h('div', { class: 'actions' }, iconBtn('trash', 'Delete entry', act(() => delMh(r.id)))) : null) },
      ],
      empty: { icon: 'clock', title: 'No man-hours booked', text: 'Add the employees who worked on this job.' },
    });
    return card({ title: h('div', { class: 'row' }, h('h3', null, 'Man hours'), badge(`Total ${fmtDuration(total)}`, 'info', true)), cls: 'mb', flush: true,
      actions: canEdit && jc.status === 'open' ? [btn('Add man hours', { cls: 'sm primary', icon: 'plus', onClick: addManhour })] : null, body: t.el });
  }

  function sparesCard() {
    const live = spares.filter((s) => !s.voided); const total = live.reduce((a, s) => a + Number(s.amount), 0);
    const t = dataTable({
      exportName: 'spares', hideToolbar: true, hideFooter: true, autoHeight: true, pageSize: 100, rows: spares, rowClass: (r) => (r.voided ? 'row-muted' : ''),
      columns: [
        { key: 'p', label: 'Spare', value: (r) => productById(r.product_id)?.item_code, render: (r) => { const p = productById(r.product_id); return h('div', null, h('div', { class: 'cell-main' }, p?.description || '?'), h('div', { class: 'cell-sub mono' }, p?.item_code || '')); } },
        { key: 'qty', label: 'Consumed (base unit)', num: true, render: (r) => {
          const p = productById(r.product_id);
          if (!(canEdit && jc.status === 'open' && !r.voided) || r.locked) return fmtQty(p, r.qty);
          const i = inp({ type: 'number', min: '0', step: p?.allow_decimal ? 'any' : '1', value: r.qty, style: { width: '110px', textAlign: 'right' }, title: 'Change the quantity actually used - the rest returns to workshop stock' });
          i.addEventListener('change', act(async () => {
            const v = num(i.value, -1); if (v < 0) { i.value = r.qty; throw new Error('Enter a quantity of zero or more'); }
            if (v === Number(r.qty)) return;
            try { await auto?.flush(); const d = Number(await rpc('jc_set_spare_qty', { p_spare: r.id, p_qty: v })); toast(d < 0 ? `${fmtNum(-d)} ${p.base_uom} returned to workshop stock` : `${fmtNum(d)} ${p.base_uom} more taken from workshop stock`); await reloadAll(); }
            catch (e) { i.value = r.qty; throw e; }
          }));
          return h('div', { class: 'row nowrap', style: { justifyContent: 'flex-end' } }, i, h('span', { class: 'small muted' }, p?.base_uom || ''));
        } },
        { key: 'rate', label: 'Rate / unit', num: true, render: (r) => fmtMoney(r.rate) }, { key: 'amount', label: 'Value', num: true, render: (r) => fmtMoney(r.amount) },
        { key: 'source', label: 'From', render: (r) => (r.locked ? badge('Outsourcing delivery - locked', 'purple', true) : r.source === 'dc' ? badge('Store issue', 'info', true) : badge('Workshop stock', 'teal', true)) },
        { key: 'work_type', label: 'Work type', render: (r) => wtCell('job_card', r, canEdit && jc.status === 'open' && !r.voided, reloadAll) },
        { key: 'note', label: 'Note' },
        { key: 'x', label: '', sortable: false, render: (r) => (r.voided ? badge('Voided', 'danger', true) : null) },
      ],
      footer: () => h('tr', null, h('td', { colspan: 3 }, 'Total spares value'), h('td', { class: 'num' }, fmtMoney(total)), h('td', { colspan: 4 })),
      empty: { icon: 'package', title: 'No spares used yet', text: 'Spares are added automatically when you acknowledge a store delivery, or use stock you already hold.' },
    });
    return card({ title: h('div', { class: 'row' }, h('h3', null, 'Spares used'), badge(fmtMoney(total), 'teal', true)), cls: 'mb', flush: true,
      actions: canEdit && jc.status === 'open' ? [btn('Use from workshop stock', { cls: 'sm primary', icon: 'plus', onClick: addSpare })] : null,
      body: h('div', null, canEdit && jc.status === 'open' && live.length ? h('div', { class: 'small muted', style: { padding: '10px 18px', borderBottom: '1px solid var(--border)' } }, 'Received a full pack but used only part of it? Change the "Consumed" quantity - the rest goes back to your workshop stock automatically.') : null, t.el) });
  }

  function materialsCard() {
    const mrows = mrfs.filter((m) => m.mrf_type !== 'outsourcing' && (m.status !== 'draft' || isWs()));
    return card({ title: 'Material requests & deliveries', cls: 'mb',
      actions: canEdit && jc.status === 'open' ? [btn('Raise MRF', { cls: 'sm primary', icon: 'clipboard', onClick: act(raiseMrf) })] : null,
      body: !mrows.length ? emptyState({ icon: 'clipboard', title: 'No material requests', text: 'Raise an MRF to request spares from a store.' }) :
        h('div', { class: 'col' }, mrows.map((m) => {
          const mdcs = dcs.filter((d) => d.mrf_id === m.id);
          return h('div', { class: 'card', style: { boxShadow: 'none' } }, h('div', { class: 'card-body row between' },
            h('div', null, h('a', { class: 'bold mono', href: isWs() || seesAll() ? `#/mrfs/${m.id}` : `#/inbox/${m.id}` }, m.mrf_no || 'Draft MRF'), h('div', { class: 'small muted' }, `${storeName(m.store_id)} · ${fmtDateTime(m.sent_at || m.created_at)}`)),
            h('div', { class: 'row' }, mdcs.map((d) => h('a', { href: `#/receipts/${d.id}`, class: 'badge b-info plain' }, `${d.dc_no || 'DC'} · ${d.status}`)), statusBadge('mrf', m.status))));
        })) });
  }

  /* ----- outsourcing requests (Outsourcing Job Card only) ----- */
  const osLabel = (m) => (m.status === 'draft' ? ['Draft', 'muted'] : m.status === 'returned' ? ['Rejected by store - correct and re-send', 'warn'] : m.status === 'closed' ? ['Closed', 'purple'] : m.os_state === 'accepted' ? ['Accepted by store', 'ok'] : ['Waiting for store', 'info']);
  const dcLabel = (d) => ({ issued: 'Awaiting your accept / reject', acknowledged: 'Accepted - consumed', reversed: 'Reversed' }[d.status] || d.status);
  function outsourcingCard() {
    const orows = mrfs.filter((m) => m.mrf_type === 'outsourcing' && (m.status !== 'draft' || isWs()));
    return card({ title: 'Outsourcing requests to stores', cls: 'mb',
      actions: canEdit && jc.status === 'open' ? [btn('Raise outsourcing request', { cls: 'sm primary', icon: 'send', onClick: act(raiseOsr) })] : null,
      body: !orows.length ? emptyState({ icon: 'truck', title: 'No outsourcing requests', text: 'Describe what you need from the store. Once the store accepts, it sends the materials with delivery challans and you accept or reject each delivery in one click.' }) :
        h('div', { class: 'col' }, orows.map((m) => {
          const [lb, tone] = osLabel(m); const mdcs = dcs.filter((d) => d.mrf_id === m.id && d.status !== 'draft');
          return h('div', { class: 'card', style: { boxShadow: 'none' } }, h('div', { class: 'card-body col' },
            h('div', { class: 'row between' }, h('div', null, h('a', { class: 'bold mono', href: `#/mrfs/${m.id}` }, m.mrf_no || 'Draft request'), h('div', { class: 'small muted' }, `${storeName(m.store_id)}${m.sent_at ? ' · ' + fmtDateTime(m.sent_at) : ''}`)), badge(lb, tone, true)),
            m.remarks ? h('div', { class: 'small' }, m.remarks) : null,
            mdcs.length ? h('div', { class: 'row', style: { flexWrap: 'wrap' } }, mdcs.map((d) => h('a', { href: `#/receipts/${d.id}`, class: `badge b-${d.status === 'issued' ? 'warn' : d.status === 'acknowledged' ? 'ok' : 'muted'} plain` }, `${d.dc_no} · ${dcLabel(d)}`))) : null));
        })) });
  }
  async function raiseOsr() {
    await auto.flush(); const miss = missingForOpen(); if (miss.length) throw new Error(`Complete the job card details first: ${miss.join(', ')}`);
    const r = await run(sb.from('mrfs').insert({ job_card_id: id, mrf_type: 'outsourcing' }).select('id').single()); navigate(`/mrfs/${r.id}`);
  }

  /* ----- actions ----- */
  async function addManhour() {
    const emps = S.employees.filter((e) => e.workshop_id === jc.workshop_id && e.active);
    if (!emps.length) throw new Error('No active employees in this workshop. Ask the manager to add employees in the Employee Master.');
    const emp = selectBox({ options: emps.map((e) => ({ value: e.id, label: e.name, sub: `${e.emp_code}${e.designation ? ' · ' + e.designation : ''}` })), placeholder: 'Select employee' });
    const now = new Date(); const s = inp({ type: 'datetime-local', value: toLocalInput(new Date(now - 3600000)) }); const e = inp({ type: 'datetime-local', value: toLocalInput(now) });
    const dur = h('div', { class: 'small muted' }); const upd = () => { const d = new Date(e.value) - new Date(s.value); dur.textContent = d >= 0 ? `Duration: ${fmtDuration(d)}` : 'End must be after start'; }; s.oninput = e.oninput = upd; upd();
    const m = modal({ title: 'Add man hours', content: h('div', { class: 'col' }, field('Employee', emp, { required: true }), h('div', { class: 'form-grid' }, field('Start', s, { required: true }), field('End', e, { required: true })), dur),
      foot: [btn('Cancel', { cls: '', onClick: () => m.close() }), btn('Add', { cls: 'primary', onClick: act(async () => {
        if (!emp.getValue()) throw new Error('Select an employee');
        if (!s.value || !e.value || new Date(e.value) < new Date(s.value)) throw new Error('End time must be after the start time');
        if (new Date(e.value) > Date.now() + 300000) throw new Error('End time cannot be in the future');
        await run(sb.from('jc_manhours').insert({ job_card_id: id, employee_id: emp.getValue(), start_ts: fromLocalInput(s.value), end_ts: fromLocalInput(e.value) }));
        toast('Man hours added'); m.close(); await reloadAll();
      }) })] });
  }

  async function addSpare() {
    const bal = await run(sb.from('stock_balances').select('*').eq('location_type', 'workshop').eq('location_id', jc.workshop_id).gt('qty', 0));
    if (!bal.length) throw new Error('Your workshop has no stock. Request materials from the store with an MRF, or move delivered items to workshop stock.');
    const avail = new Map(bal.map((b) => [b.product_id, Number(b.qty)]));
    const prod = selectBox({ options: bal.map((b) => productById(b.product_id)).filter(Boolean).map((p) => ({ value: p.id, label: `${p.item_code} · ${p.description}`, sub: `Available: ${fmtQty(p, avail.get(p.id))}` })), placeholder: 'Select spare from your stock', onChange: upd });
    const qty = inp({ type: 'number', min: '0', step: 'any', placeholder: 'Quantity' }); const note = inp({ placeholder: 'Optional note' }); const wt = wtPicker();
    const unit = h('span', { class: 'muted' }); const info = h('div', { class: 'small muted' });
    function upd() { const p = productById(prod.getValue()); unit.textContent = p ? p.base_uom : ''; qty.step = p?.allow_decimal ? 'any' : '1'; info.textContent = p ? `Available ${fmtQty(p, avail.get(p.id))}${p.allow_decimal ? ' · decimals allowed' : ' · whole numbers only'}` : ''; }
    const m = modal({ title: 'Use spare from workshop stock', content: h('div', { class: 'col' }, field('Spare', prod, { required: true }), field('Quantity consumed', h('div', { class: 'row nowrap' }, qty, unit), { required: true }), info, field('Work type', wt, { required: wtM0(), hint: wtHint() }), field('Note', note)),
      foot: [btn('Cancel', { cls: '', onClick: () => m.close() }), btn('Add to job card', { cls: 'primary', onClick: act(async () => {
        const p = productById(prod.getValue()); if (!p) throw new Error('Select a spare');
        const q = num(qty.value); if (!(q > 0)) throw new Error('Enter a quantity greater than zero');
        if (q > avail.get(p.id)) throw new Error(`Only ${fmtQty(p, avail.get(p.id))} available in your workshop stock`);
        wtCheck(wt); await auto?.flush(); const nid = await rpc('jc_consume', { p_jc: id, p_product: p.id, p_qty: q, p_note: note.value.trim() || null });
        try { await wtSave('job_card', nid, wt); } catch (e) { toast(e.message || 'Work type not saved - set it in the table', 'warn'); }
        toast('Spare added'); m.close(); await reloadAll();
      }) })] });
  }

  async function delMh(mid) { if (!(await confirmBox({ title: 'Delete this man-hour entry?', message: 'It is removed completely. The audit log keeps a record of who deleted it.', tone: 'danger', confirmText: 'Delete' }))) return; await rpc('jc_delete_manhour', { p_id: mid }); toast('Entry deleted', 'warn'); await reloadAll(); }

  async function voidLine(kind, lineId) {
    const reason = await promptBox({ title: 'Void this entry', message: kind === 'spare' ? 'The quantity goes back to your workshop stock and a reversing entry is written to the ledger.' : 'The entry stays on record, marked as voided.', label: 'Reason', tone: 'danger', confirmText: 'Void entry' });
    if (!reason) return;
    await rpc('jc_void_line', { p_kind: kind, p_id: lineId, p_reason: reason }); toast('Entry voided', 'warn'); await reloadAll();
  }

  async function doOpen() {
    const miss = missingForOpen(); if (miss.length) throw new Error(`Please fill: ${miss.join(', ')}`);
    await auto.flush(); const no = await rpc('jc_open', { p_id: id });
    toast(`Job card ${no} created`); replacePath(`${jc.jc_type === 'outsourcing' ? '/ojc' : '/jobcards'}/${id}`); await reloadAll();
  }
  async function delDraft() {
    if (!(await confirmBox({ title: 'Delete this draft?', message: 'The draft will be removed permanently. (Created job cards can never be deleted.)', tone: 'danger', confirmText: 'Delete draft' }))) return;
    auto.disable(); canEdit = false; await run(sb.from('job_cards').delete().eq('id', id)); toast('Draft deleted'); navigate(jc.jc_type === 'outsourcing' ? '/ojc' : '/jobcards');
  }
  async function doComplete() {
    await auto.flush();
    if (modRule('manhours') && !manhours.some((m) => !m.voided)) throw new Error('Add at least one man-hour entry before completing the job card');
    if (!(jc.cause || '').trim()) { fields.cause.classList.add('invalid'); fields.cause.focus(); throw new Error('Cause is mandatory to complete the job card'); }
    if (!(jc.corrective || '').trim()) { fields.corrective.classList.add('invalid'); fields.corrective.focus(); throw new Error('Corrective action is mandatory to complete the job card'); }
    const pendingMrf = mrfs.filter((m) => ['draft', 'returned'].includes(m.status)); const openMrf = mrfs.filter((m) => m.status === 'sent');
    const lastEnd = manhours.filter((x) => !x.voided).reduce((a, x) => (new Date(x.end_ts) > a ? new Date(x.end_ts) : a), new Date(0));
    const ts = inp({ type: 'datetime-local', value: toLocalInput(new Date()), max: toLocalInput(new Date()), min: toLocalInput(lastEnd) });
    const m = modal({ title: 'Complete job card', content: h('div', { class: 'col' },
      banner('info', 'Completion sends the job card to your workshop manager for approval. Open MRF lines that are not fulfilled will be closed automatically.'),
      pendingMrf.length ? banner('warn', `${pendingMrf.length} draft / returned MRF(s) must be sent or deleted first.`) : null,
      openMrf.length ? banner('warn', `${openMrf.length} open MRF(s) will be closed.`) : null,
      field('Completion date & time', ts, { required: true, hint: lastEnd.getTime() ? `Cannot be in the future, and cannot be earlier than the last man-hour end (${fmtDateTime(lastEnd)}).` : 'Cannot be in the future.' })),
    foot: [btn('Cancel', { cls: '', onClick: () => m.close() }), btn('Mark as complete', { cls: 'success', onClick: act(async () => {
      if (!ts.value) throw new Error('Enter the completion time');
      if (new Date(ts.value) > new Date(Date.now() + 60000)) throw new Error('Completion time cannot be in the future');
      if (new Date(ts.value) < lastEnd) throw new Error(`Completion time cannot be earlier than the last man-hour end (${fmtDateTime(lastEnd)})`);
      await rpc('jc_complete', { p_id: id, p_completed_at: fromLocalInput(ts.value) }); toast('Job card completed - sent for approval'); m.close(); await reloadAll();
    }) })] });
  }
  async function doFinalize() {
    if (!(await confirmBox({ title: 'Approve & finalize?', message: 'After finalizing, the job card is locked and cannot be modified. Any later correction must be reversed step by step.', confirmText: 'Finalize', tone: 'success' }))) return;
    await rpc('jc_finalize', { p_id: id }); toast('Job card finalized'); await reloadAll();
  }
  async function doSendBack() { const r = await promptBox({ title: 'Send back for correction', label: 'What needs to be corrected?', confirmText: 'Send back' }); if (!r) return; await rpc('jc_send_back', { p_id: id, p_reason: r }); toast('Sent back to the workshop', 'warn'); await reloadAll(); }
  async function doReverse() { const r = await promptBox({ title: 'Reverse finalization', message: 'The job card returns to "Awaiting approval". The reason is written to the audit log.', label: 'Reason', tone: 'danger', confirmText: 'Reverse' }); if (!r) return; await rpc('jc_reverse_finalize', { p_id: id, p_reason: r }); toast('Finalization reversed', 'warn'); await reloadAll(); }
  async function raiseMrf() {
    await auto.flush(); const miss = missingForOpen(); if (miss.length) throw new Error(`Complete the job card details first: ${miss.join(', ')}`);
    const r = await run(sb.from('mrfs').insert({ job_card_id: id }).select('id').single()); navigate(`/mrfs/${r.id}`);
  }

  async function doPrint() {
    if (auto) await auto.flush().catch(() => {});
    const d = canEdit && fields ? collect() : jc; const v = vehicleById(d.vehicle_id);
    if ((!v && !d.asset_id) || !(d.complaint || '').trim()) throw new Error('Select the vehicle or asset and enter the complaint before printing.');
    const { data: petty } = await sb.from('petty_cash').select('*').eq('card_kind', 'job_card').eq('card_id', jc.id).order('created_at');
    printPreview(jc.jc_no || 'Job card', jcPrintHtml(jc, d, manhours, spares, petty || []));
  }

  await load(); await acquire(); draw();
  view.flush = async () => { if (auto) await auto.flush(); };
  view.destroy = async () => {
    destroyed = true;
    if (canEdit) {
      try { if (auto) await auto.flush(); } catch { /* ignore */ }
      try { if (fields && isBlankDraft({ ...jc, ...collect() })) await sb.from('job_cards').delete().eq('id', id).eq('status', 'draft'); } catch { /* ignore */ }
      await unlockDoc('job_card', id);
    }
  };
  view.refresh = async () => { if (canEdit || document.querySelector('.overlay')) return; await load(); draw(); };
  view.liveNotice = () => {};
  return view;
}
