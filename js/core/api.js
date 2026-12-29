// Supabase client + data helpers + application state/lookups
import { ROLE_LABEL } from './format.js';
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { CONFIG } from '../config.js';

export const sb = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

const fail = (error) => { const e = new Error(error.message || 'Request failed'); e.code = error.code; e.details = error.details; throw e; };

// run a query builder and return data (throws on error)
export async function run(builder) {
  const { data, error } = await builder;
  if (error) fail(error);
  return data;
}
export async function rpc(name, args = {}) {
  const { data, error } = await sb.rpc(name, args);
  if (error) fail(error);
  return data;
}
export async function count(builder) {
  const { count: c, error } = await builder;
  if (error) fail(error);
  return c || 0;
}
// Fetch all rows (pages of 1000)
export async function fetchAll(makeQuery) {
  let from = 0; const out = [];
  for (;;) {
    const { data, error } = await makeQuery().range(from, from + 999);
    if (error) fail(error);
    out.push(...data); if (data.length < 1000) break; from += 1000;
  }
  return out;
}

/* ------------------------------------------------------------------ app state */
export const S = {
  user: null, profile: null, userWs: [], userSt: [], settings: {}, settingRows: [],
  workshops: [], stores: [], companies: [], departments: [], vendors: [], dropdowns: [], profiles: [], products: [], vehicles: [], employees: [],
};
export const role = () => S.profile?.role;
export const isAdmin = () => role() === 'admin' || role() === 'controller';   // Administrator + Controller
export const isSuper = () => role() === 'admin';   // the real Administrator (Settings, Storage, administrator accounts)
export const isWH = () => role() === 'workshop_head';
export const isViewer = () => role() === 'viewer' || role() === 'workshop_head';   // read-only roles
export const seesAll = () => ['admin', 'controller', 'viewer', 'workshop_head'].includes(role());   // see every workshop / store
export const isManager = () => role() === 'workshop_manager';
export const isWs = () => role() === 'workshop_manager' || role() === 'workshop_supervisor';
export const isStore = () => role() === 'store_user';
export const isPurchase = () => role() === 'purchase_user' || role() === 'purchase_manager';
export const isPurchaseMgr = () => role() === 'purchase_manager';
export const isDept = () => role() === 'dept_user' || role() === 'dept_manager';
export const purchaseOn = () => setting('enable_purchase_module', false) === true;
export const myDept = () => S.profile?.department_id || null;
export const isDeptMgrOf = (dept) => isAdmin() || (['dept_manager', 'workshop_manager'].includes(role()) && !!dept && myDept() === dept);
export const NEW_ROLES = ['dept_user', 'dept_manager', 'purchase_user', 'purchase_manager'];
export const myWorkshopId = () => S.profile?.workshop_id || null;
export const myStoreId = () => S.profile?.store_id || null;
// every workshop / store the user is linked to (the "working" one first). A user without extra links has just one.
const _ids = (primary, rows, key) => { const out = new Set(); if (primary) out.add(primary); (rows || []).forEach((r) => { if (r.user_id === S.user?.id && r[key]) out.add(r[key]); }); return [...out]; };
export const myWorkshopIds = () => _ids(S.profile?.workshop_id, S.userWs, 'workshop_id');
export const myStoreIds = () => _ids(S.profile?.store_id, S.userSt, 'store_id');
export const isMyWs = (id) => !!id && myWorkshopIds().includes(id);
export const isMyStore = (id) => !!id && myStoreIds().includes(id);
export const placesOf = (userId, kind) => { const p = S.profiles.find((x) => x.id === userId); const rows = kind === 'ws' ? S.userWs : S.userSt; const key = kind === 'ws' ? 'workshop_id' : 'store_id'; const out = new Set(); if (p?.[key]) out.add(p[key]); (rows || []).forEach((r) => { if (r.user_id === userId) out.add(r[key]); }); return [...out]; };
// filter helper: one id -> eq, several -> in
export const eqCol = (q, col, v) => (Array.isArray(v) ? (v.length === 1 ? q.eq(col, v[0]) : q.in(col, v)) : q.eq(col, v));
export const pgArr = (ids) => (ids && ids.length ? `{${ids.join(',')}}` : null);

// ---- strict read-only enforcement for the Viewer role (the database blocks writes too; this stops them at the source)
const RO_MSG = 'Viewer access is read-only - this action is not allowed.';
const RO_RPC_OK = new Set(['vehicle_open_jobs', 'lock_acquire', 'lock_release', 'lock_release_all', 'doc_search', 'jc_home_list', 'cjc_home_list', 'mrf_home_list', 'mrf_unattended_list', 'dash_overview', 'dash_top_spares']);   // read-only lookups
const WH_RPC_OK = new Set(['wh_mrf_approve', 'wh_mrf_hold', 'wh_mrf_release', 'wh_line_hold', 'wh_line_release', 'notif_mark_read', 'notif_mark_all_read']);
let _locked = false;
export function lockDownViewer() {
  if (_locked) return; _locked = true;
  const from = sb.from.bind(sb);
  const W = ['insert', 'update', 'upsert', 'delete'];
  sb.from = (t) => new Proxy(from(t), { get(o, k) { if (W.includes(k)) return () => { throw new Error(RO_MSG); }; const v = o[k]; return typeof v === 'function' ? v.bind(o) : v; } });
  const rp = sb.rpc.bind(sb);
  sb.rpc = (name, ...a) => { if (!RO_RPC_OK.has(name) && !(isWH() && WH_RPC_OK.has(name))) throw new Error(RO_MSG); return rp(name, ...a); };
  sb.functions.invoke = async () => { throw new Error(RO_MSG); };
  if (!sb.storage) return;
  const sfrom = sb.storage.from.bind(sb.storage);
  sb.storage.from = (bk) => { const o = sfrom(bk); ['upload', 'update', 'remove', 'move', 'copy'].forEach((m) => { o[m] = async () => { throw new Error(RO_MSG); }; }); return o; };
}
// pages a Viewer may ever open (never any administration page); the admin can block more of them for the whole role
export const VIEWER_PAGES = [
  ['/dashboard', 'Dashboard'], ['/jobcards', 'Job Cards'], ['/ojc', 'Outsourcing Job Cards'], ['/cjc', 'Consumable Job Cards'], ['/fjc', 'Facility Job Cards'], ['/sjc', 'Spare Job Cards'], ['/scrap', 'Scrap'], ['/scrap-inbox', 'Scrap Inbox'], ['/transfers', 'Stock Transfers'], ['/vehicle-history', 'Vehicle History'],
  ['/damaged', 'Damaged Products'], ['/mrfs', 'Material Requests'], ['/receipts', 'Receive Materials'], ['/returns', 'Returns'], ['/inbox', 'MRF Inbox'], ['/dcs', 'Delivery Challans'],
  ['/return-inbox', 'Return Inbox'], ['/inwards', 'Stock Inward'], ['/stock', 'Stock (All Locations)'], ['/ledger', 'Stock Ledger'], ['/reports', 'Reports'],
  ['/pi', 'Purchase Indents'], ['/po', 'Purchase Orders'], ['/grn', 'GRN'], ['/products', 'Spare Parts'], ['/vehicles', 'Vehicles'], ['/assets', 'Asset Master'], ['/asset-moves', 'Asset Movement'], ['/employees', 'Employees'],
];
export function viewerCan(path) {
  const base = '/' + String(path).split('/')[1];
  if (!VIEWER_PAGES.some(([p]) => p === base)) return false;
  let blocked = S.settings.viewer_blocked_pages; if (!Array.isArray(blocked)) blocked = [];
  return !blocked.includes(base) || base === '/dashboard';
}
export const setting = (k, d) => (S.settings[k] === undefined ? d : S.settings[k]);

export async function loadMasters() {
  const [ws, st, pr, dd, set, prods, veh, emp, co, dp, vn, uw, us] = await Promise.all([
    run(sb.from('workshops').select('*').order('name')),
    run(sb.from('stores').select('*').order('name')),
    run(sb.from('profiles').select('*').order('full_name')),
    run(sb.from('dropdown_options').select('*').order('sort_order').order('value')),
    run(sb.from('settings').select('*')),
    fetchAll(() => sb.from('products').select('*').order('item_code')),
    fetchAll(() => sb.from('vehicles').select('*').order('reg_no')),
    fetchAll(() => sb.from('employees').select('*').order('name')),
    run(sb.from('companies').select('*').order('name')),
    run(sb.from('departments').select('*').order('name')),
    run(sb.from('vendors').select('*').order('name')),
    run(sb.from('user_workshops').select('*')).catch(() => []),
    run(sb.from('user_stores').select('*')).catch(() => []),
  ]);
  S.workshops = ws; S.stores = st; S.profiles = pr; S.dropdowns = dd; S.products = prods; S.vehicles = veh; S.employees = emp; S.companies = co; S.departments = dp; S.vendors = vn; S.userWs = uw; S.userSt = us;
  S.assets = await fetchAssets();
  S.settingRows = set; S.settings = Object.fromEntries(set.map((r) => [r.key, r.value]));
}
// BOV / RC Bin assets (patch 29). Empty when the patch is not installed yet.
const fetchAssets = () => fetchAll(() => sb.from('assets').select('*').order('asset_code')).catch(() => []);
export async function reload(...names) {
  const map = {
    assets: async () => (S.assets = await fetchAssets()),
    workshops: async () => (S.workshops = await run(sb.from('workshops').select('*').order('name'))),
    stores: async () => (S.stores = await run(sb.from('stores').select('*').order('name'))),
    companies: async () => (S.companies = await run(sb.from('companies').select('*').order('name'))),
    departments: async () => (S.departments = await run(sb.from('departments').select('*').order('name'))),
    vendors: async () => (S.vendors = await run(sb.from('vendors').select('*').order('name'))),
    profiles: async () => { S.profiles = await run(sb.from('profiles').select('*').order('full_name')); S.userWs = await run(sb.from('user_workshops').select('*')).catch(() => []); S.userSt = await run(sb.from('user_stores').select('*')).catch(() => []); },
    dropdowns: async () => (S.dropdowns = await run(sb.from('dropdown_options').select('*').order('sort_order').order('value'))),
    settings: async () => { S.settingRows = await run(sb.from('settings').select('*')); S.settings = Object.fromEntries(S.settingRows.map((r) => [r.key, r.value])); },
    products: async () => (S.products = await fetchAll(() => sb.from('products').select('*').order('item_code'))),
    vehicles: async () => (S.vehicles = await fetchAll(() => sb.from('vehicles').select('*').order('reg_no'))),
    employees: async () => (S.employees = await fetchAll(() => sb.from('employees').select('*').order('name'))),
  };
  await Promise.all(names.map((n) => map[n]()));
}

/* ------------------------------------------------------------------ lookups */
const idx = (arr) => new Map(arr.map((x) => [x.id, x]));
export const wsById = (id) => S.workshops.find((x) => x.id === id);
export const storeById = (id) => S.stores.find((x) => x.id === id);
export const productById = (id) => S.products.find((x) => x.id === id);
export const vehicleById = (id) => S.vehicles.find((x) => x.id === id);
export const assetById = (id) => (S.assets || []).find((x) => x.id === id);
// what a job card (or a card line) is for: vehicle registration and / or asset ID
export const unitLabel = (r) => [vehicleById(r?.vehicle_id)?.reg_no, assetById(r?.asset_id)?.asset_code].filter(Boolean).join(' / ');
export const assetOptions = (module) => (S.assets || []).filter((a) => a.module === module && a.status === 'active').map((a) => ({ value: a.id, label: a.asset_code, sub: [a.asset_type, a.zone, wsName(a.workshop_id)].filter(Boolean).join(' · ') }));
export const employeeById = (id) => S.employees.find((x) => x.id === id);
export const companyById = (id) => S.companies.find((x) => x.id === id);
export const companyName = (id) => companyById(id)?.name || '—';
export const departmentName = (id) => S.departments.find((x) => x.id === id)?.name || '—';
export const vendorById = (id) => S.vendors.find((x) => x.id === id);
export const wsName = (id) => wsById(id)?.name || '—';
export const storeName = (id) => storeById(id)?.name || '—';
export const userName = (id) => S.profiles.find((x) => x.id === id)?.full_name || '—';
export const myWorkshop = () => wsById(myWorkshopId());
export const myStore = () => storeById(myStoreId());
// Modules (patch 28). Workshops, vehicles and documents carry one; BOV / RC Bin keep their own lists ("work_type:bov").
export const MODULES = { workshop: 'Workshop', bov: 'BOV', rcbin: 'RC Bin' };
export const MODULE_LISTS = ['complaint_type', 'work_type', 'job_type', 'asset_type'];
export const moduleName = (m) => MODULES[m] || MODULES.workshop;
export const moduleOptions = () => Object.entries(MODULES).map(([value, label]) => ({ value, label }));
export const wsModule = (id) => wsById(id)?.module || 'workshop';
export const moduleWsIds = (m) => S.workshops.filter((w) => (w.module || 'workshop') === m).map((w) => w.id);
export const multiModule = () => new Set(S.workshops.map((w) => w.module || 'workshop')).size > 1;
export const listCategory = (category, m) => (m === 'workshop' ? category : `${category}:${m}`);
// role titles follow the module of the workshop: same rights, different name
const MODULE_TITLES = { bov: { workshop_manager: 'BOV Incharge', workshop_supervisor: 'BOV Supervisor' }, rcbin: { workshop_manager: 'RC Manager', workshop_supervisor: 'RC Supervisor' } };
export const roleLabel = (r, wsId) => MODULE_TITLES[wsModule(wsId)]?.[r] || ROLE_LABEL[r] || r;
export const mgrTitle = (wsId) => roleLabel('workshop_manager', wsId);

export const dropdown = (category, activeOnly = true, module = null) => {
  let cats = [category];
  if (MODULE_LISTS.includes(category)) {
    const m = module || (isWs() ? wsModule(myWorkshopId()) : null);   // others see every module's values
    cats = (m ? [m] : Object.keys(MODULES)).map((x) => listCategory(category, x));
  }
  return [...new Set(S.dropdowns.filter((d) => cats.includes(d.category) && (!activeOnly || d.active)).map((d) => d.value))];
};

// vehicles whose FC (fitness certificate) has expired or expires within the alert period
export const fcDays = (v) => { if (!v?.fc_expiry) return null; const t = new Date(); t.setHours(0, 0, 0, 0); return Math.round((new Date(`${v.fc_expiry}T00:00:00`) - t) / 86400000); };
export const fcAlertDays = () => Number(setting('fc_alert_days', 30)) || 30;
export const fcDue = (v) => { const d = fcDays(v); return d !== null && d <= fcAlertDays(); };
export const fcText = (v) => { const d = fcDays(v); return d === null ? '' : d < 0 ? `FC expired ${-d} day(s) ago` : d === 0 ? 'FC expires today' : `FC expires in ${d} day(s)`; };
export const productLabel = (p) => (p ? `${p.item_code} · ${p.description}` : '—');
export const vehicleLabel = (v) => (v ? `${v.reg_no}${v.make || v.model ? ` · ${[v.make, v.model].filter(Boolean).join(' ')}` : ''}` : '—');
export { idx };

// Option builders for selectBox
export const productOptions = (activeOnly = true) => S.products.filter((p) => !activeOnly || p.status === 'active')
  .map((p) => ({ value: p.id, label: `${p.item_code} · ${p.description}`, sub: [p.brand, p.spare_type, p.part_no].filter(Boolean).join(' · '), search: `${p.part_no || ''} ${p.model_ref || ''} ${p.category || ''}` }));
export const vehicleOptions = (activeOnly = true) => S.vehicles.filter((v) => !activeOnly || v.active)
  .map((v) => ({ value: v.id, label: v.reg_no, sub: [v.fleet_no, v.vehicle_type, v.make, v.model].filter(Boolean).join(' · '), search: `${v.chassis_no || ''} ${v.engine_no || ''}` }));
export const workshopOptions = (activeOnly = true) => S.workshops.filter((w) => !activeOnly || w.active).map((w) => ({ value: w.id, label: w.name, sub: w.code }));
export const companyOptions = (activeOnly = true, keep = null) => S.companies.filter((c) => !activeOnly || c.active || c.id === keep).map((c) => ({ value: c.id, label: c.name, sub: [c.gst_no && `GSTIN ${c.gst_no}`, c.cin && `CIN ${c.cin}`].filter(Boolean).join(' · ') }));
export const departmentOptions = (activeOnly = true, keep = null) => S.departments.filter((d) => !activeOnly || d.active || d.id === keep).map((d) => ({ value: d.id, label: d.name, sub: d.code || '' }));
export const vendorOptions = (activeOnly = true, keep = null) => S.vendors.filter((v) => !activeOnly || v.active || v.id === keep).map((v) => ({ value: v.id, label: v.name, sub: [v.code, v.gstin].filter(Boolean).join(' · ') }));
export const storeOptions = (activeOnly = true) => S.stores.filter((w) => !activeOnly || w.active).map((w) => ({ value: w.id, label: w.name, sub: w.code }));

/* ------------------------------------------------------------------ locks */
const held = new Map(); let beat = null;
export async function lockDoc(type, id) {
  const r = await rpc('lock_acquire', { p_type: type, p_id: id });
  if (r.ok) {
    held.set(`${type}:${id}`, { type, id });
    if (!beat) beat = setInterval(() => held.forEach((l) => rpc('lock_acquire', { p_type: l.type, p_id: l.id }).catch(() => {})), 30000);
  }
  return r;
}
export async function unlockDoc(type, id) {
  held.delete(`${type}:${id}`);
  if (!held.size && beat) { clearInterval(beat); beat = null; }
  try { await rpc('lock_release', { p_type: type, p_id: id }); } catch { /* ignore */ }
}
export async function unlockAll() {
  held.clear(); if (beat) { clearInterval(beat); beat = null; }
  try { await rpc('lock_release_all'); } catch { /* ignore */ }
}

/* ------------------------------------------------------------------ pending counts (nav badges / bell) */
export async function pendingCounts() {
  const c = (t, f) => count(f(sb.from(t).select('id', { count: 'exact', head: true })));
  const r = role(); const out = {};
  if (r === 'workshop_manager' || r === 'workshop_supervisor') {
    const ws = myWorkshopIds();   // home-workshop rows of other workshops are view-only and must not be counted
    const [jd, jo, mr, dc, rq, cd, ca, fd, fa, od, oa] = await Promise.all([
      c('job_cards', (q) => eqCol(q, 'workshop_id', ws).eq('jc_type', 'regular').eq('status', 'draft')),
      c('job_cards', (q) => eqCol(q, 'workshop_id', ws).eq('jc_type', 'regular').eq('status', 'completed')),
      c('mrfs', (q) => eqCol(q, 'workshop_id', ws).eq('status', 'returned')),
      c('delivery_challans', (q) => eqCol(q, 'workshop_id', ws).eq('status', 'issued')),
      c('return_queue', (q) => q.eq('status', 'queued')),
      c('consumable_jcs', (q) => eqCol(q, 'workshop_id', ws).eq('card_type', 'consumable').eq('status', 'draft')),
      c('consumable_jcs', (q) => eqCol(q, 'workshop_id', ws).eq('card_type', 'consumable').eq('status', 'completed')),
      c('consumable_jcs', (q) => eqCol(q, 'workshop_id', ws).eq('card_type', 'facility').eq('status', 'draft')),
      c('consumable_jcs', (q) => eqCol(q, 'workshop_id', ws).eq('card_type', 'facility').eq('status', 'completed')),
      c('job_cards', (q) => eqCol(q, 'workshop_id', ws).eq('jc_type', 'outsourcing').eq('status', 'draft')),
      c('job_cards', (q) => eqCol(q, 'workshop_id', ws).eq('jc_type', 'outsourcing').eq('status', 'completed')),
    ]);
    if (r === 'workshop_manager') {
      try {
        const [cr, hj, lj] = await Promise.all([c('mrfs', (q) => eqCol(q, 'workshop_id', ws).eq('status', 'sent').eq('close_req_state', 'requested')), c('mrfs', (q) => eqCol(q, 'workshop_id', ws).eq('status', 'sent').eq('wh_hold', true).is('wh_hold_justification', null)), c('mrf_lines', (q) => q.eq('wh_hold', true).is('wh_hold_justification', null))]);
        Object.assign(out, { closeReq: cr, holdJust: hj + lj });
        const [sti, scd] = await Promise.all([c('stock_transfers', (q) => eqCol(q, 'to_workshop', ws).eq('status', 'sent')), c('scrap_dcs', (q) => eqCol(q, 'workshop_id', ws).eq('status', 'draft'))]);
        const [sjd, sja] = await Promise.all([c('consumable_jcs', (q) => eqCol(q, 'workshop_id', ws).eq('card_type', 'spare').eq('status', 'draft')), c('consumable_jcs', (q) => eqCol(q, 'workshop_id', ws).eq('card_type', 'spare').eq('status', 'completed'))]);
        Object.assign(out, { stIn: sti, scrapDrafts: scd, sjcDrafts: sjd, sjcApproval: sja });
      } catch { /* patch 18 not installed yet */ }
    }
    Object.assign(out, { fjcDrafts: fd, fjcApproval: r === 'workshop_manager' ? fa : 0, cjcDrafts: cd, cjcApproval: r === 'workshop_manager' ? ca : 0, jcDrafts: jd, jcApproval: r === 'workshop_manager' ? jo : 0, ojcDrafts: od, ojcApproval: r === 'workshop_manager' ? oa : 0, mrfReturned: mr, receipts: dc, queue: rq });
    if (wsModule(myWorkshopId()) !== 'workshop') {
      try { out.assetIn = await c('asset_dcs', (q) => eqCol(q, 'to_workshop', ws).eq('kind', 'move').eq('status', 'sent')); } catch { /* patch 29 not installed yet */ }
    }
  } else if (r === 'store_user') {
    const [m, d, rd] = await Promise.all([
      c('mrfs', (q) => q.eq('status', 'sent')),
      c('delivery_challans', (q) => q.eq('status', 'draft')),
      c('return_dcs', (q) => q.eq('status', 'sent')),
    ]);
    Object.assign(out, { mrfInbox: m, dcDrafts: d, rdcInbox: rd });
    try { out.scrapInbox = await c('scrap_dcs', (q) => q.eq('status', 'sent')); } catch { /* patch 19 not installed yet */ }
    try { out.scrapInbox = (out.scrapInbox || 0) + await c('asset_dcs', (q) => eqCol(q, 'store_id', myStoreIds()).eq('kind', 'scrap').eq('status', 'sent')); } catch { /* patch 29 not installed yet */ }
  }
  if (r === 'workshop_head') {
    const [wp, wh] = await Promise.all([c('mrfs', (q) => q.eq('status', 'sent').eq('wh_state', 'pending')), c('mrfs', (q) => q.eq('status', 'sent').eq('wh_hold', true).not('wh_hold_justification', 'is', null))]);
    Object.assign(out, { whPending: wp, whJustified: wh });
  }
  if (!['viewer', 'workshop_head', 'admin', 'controller'].includes(r) && purchaseOn()) {
    try {
      const me = S.profile.id; const dept = myDept();
      const [pa, pr, pur, pos, por, poa] = await Promise.all([
        dept && ['dept_manager', 'workshop_manager'].includes(r) ? c('purchase_indents', (q) => q.eq('department_id', dept).in('status', ['submitted', 'purchase_returned'])) : 0,
        c('purchase_indents', (q) => q.eq('created_by', me).eq('status', 'returned')),
        isPurchase() ? c('purchase_indents', (q) => q.eq('status', 'approved')) : 0,
        r === 'purchase_manager' ? c('purchase_orders', (q) => q.in('status', ['submitted', 'store_returned'])) : 0,
        r === 'purchase_user' ? c('purchase_orders', (q) => q.eq('created_by', me).eq('status', 'returned')) : 0,
        r === 'store_user' ? c('purchase_orders', (q) => q.eq('status', 'assigned').in('store_id', myStoreIds())) : 0,
      ]);
      Object.assign(out, { piApproval: pa + pr, piOpen: pur, poAction: pos + por + poa });
    } catch { /* purchase tables not installed yet */ }
  }
  return out;
}

/* ------------------------------------------------------------------ auth */
export async function adminFn(payload) {
  const { data, error } = await sb.functions.invoke(CONFIG.ADMIN_FUNCTION, { body: payload });
  if (error) {
    let msg = error.message;
    try { const j = await error.context?.json?.(); if (j?.error) msg = j.error; } catch { /* ignore */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}
