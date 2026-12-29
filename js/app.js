// Application bootstrap: auth, shell (sidebar/topbar), routes, live sync
import { CONFIG, isConfigured } from './config.js';
import { sb, S, setting, loadMasters, role, isAdmin, isWs, isStore, isManager, myWorkshop, myStore, pendingCounts, unlockAll, seesAll, purchaseOn, isPurchase, myDept, lockDownViewer, viewerCan, VIEWER_PAGES, isViewer, myWorkshopIds, myStoreIds, myWorkshopId, myStoreId, wsName, storeName, rpc, roleLabel, multiModule, wsModule } from './core/api.js';
import { h, $, clear, icon, toast, errMsg, modal, popover, closePopovers, field, inp, act, banner } from './core/ui.js';
import { showBack, goBack, onNav, listNav, stepList } from './core/navstack.js';
import { defineRoutes, startRouter, navigate, currentView } from './core/router.js';
import { startSession, stopSession, doLogout } from './core/session.js';
import { greeting, initials, debounce } from './core/format.js';
import { startNotify, stopNotify, reloadNotify, notificationsBlock, unreadCount } from './core/notify.js';

const app = document.getElementById('app');
const lazy = (file, fn) => () => import(`./modules/${file}.js`).then((m) => ({ render: m[fn] }));
const WS = ['workshop_manager', 'workshop_supervisor'];
const PUR = ['purchase_user', 'purchase_manager'];
const DEPT = ['dept_user', 'dept_manager'];
const ALL = ['admin', 'workshop_manager', 'workshop_supervisor', 'store_user', 'viewer', ...PUR, ...DEPT];
const PURCH_ROLES = ['admin', 'workshop_manager', 'workshop_supervisor', 'store_user', 'viewer', ...PUR, ...DEPT];
const OLD = ['admin', 'workshop_manager', 'workshop_supervisor', 'store_user', 'viewer'];   // roles of the workshop / store side

const ROUTES = [
  { path: '/dashboard', title: 'Dashboard', view: lazy('dashboard', 'render'), roles: ALL },
  // workshop
  { path: '/jobcards', title: 'Job Cards', view: lazy('jobcards', 'list'), roles: ['admin', ...WS] },
  { path: '/jobcards/:id', title: 'Job Card', view: lazy('jobcards', 'detail'), roles: ['admin', ...WS, 'store_user'] },
  { path: '/ojc', title: 'Outsourcing Job Cards', view: lazy('jobcards', 'listOutsourcing'), roles: ['admin', ...WS] },
  { path: '/ojc/:id', title: 'Outsourcing Job Card', view: lazy('jobcards', 'detail'), roles: ['admin', ...WS, 'store_user'] },
  { path: '/cjc', title: 'Consumable Job Cards', view: lazy('cjc', 'list'), roles: ['admin', ...WS] },
  { path: '/cjc/:id', title: 'Consumable Job Card', view: lazy('cjc', 'detail'), roles: ['admin', ...WS] },
  { path: '/fjc', title: 'Facility Job Cards', view: lazy('cjc', 'listFacility'), roles: ['admin', ...WS] },
  { path: '/fjc/:id', title: 'Facility Job Card', view: lazy('cjc', 'detail'), roles: ['admin', ...WS] },
  { path: '/sjc', title: 'Spare Job Cards', view: lazy('cjc', 'listSpare'), roles: ['admin', ...WS] },
  { path: '/sjc/:id', title: 'Spare Job Card', view: lazy('cjc', 'detail'), roles: ['admin', ...WS] },
  { path: '/scrap', title: 'Scrap', view: lazy('scrap', 'workshop'), roles: ['admin', ...WS] },
  { path: '/scrap-inbox', title: 'Scrap Inbox', view: lazy('scrap', 'inbox'), roles: ['admin', 'store_user'] },
  { path: '/transfers', title: 'Stock Transfers', view: lazy('transfers', 'render'), roles: ['admin', 'workshop_manager'] },
  { path: '/assets', title: 'Asset Master', view: lazy('assets', 'assets'), roles: ['admin', ...WS] },
  { path: '/asset-moves', title: 'Asset Movement', view: lazy('assets', 'moves'), roles: ['admin', ...WS] },
  { path: '/vehicle-history', title: 'Vehicle History', view: lazy('vehiclehistory', 'render'), roles: ['admin', ...WS] },
  { path: '/reports', title: 'Reports', view: lazy('reports', 'render'), roles: ALL },
  { path: '/damaged', title: 'Damaged Products Stock', view: lazy('damaged', 'render'), roles: ['admin', ...WS] },
  { path: '/mrfs', title: 'Material Requests', view: lazy('mrf', 'list'), roles: ['admin', ...WS] },
  { path: '/mrfs/:id', title: 'Material Request', view: lazy('mrf', 'detail'), roles: ['admin', ...WS] },
  { path: '/receipts', title: 'Receive Materials', view: lazy('receipts', 'list'), roles: ['admin', ...WS] },
  { path: '/receipts/:id', title: 'Delivery Challan', view: lazy('receipts', 'detail'), roles: ['admin', ...WS] },
  { path: '/returns', title: 'Returns', view: lazy('returns', 'workshopList'), roles: ['admin', ...WS] },
  { path: '/returns/:id', title: 'Return Delivery Challan', view: lazy('returns', 'workshopDetail'), roles: ['admin', ...WS] },
  { path: '/wh', title: 'Workshop Head Approvals', view: lazy('wh', 'render'), roles: ['workshop_head', 'admin'] },
  { path: '/wstock', title: 'Workshop Stock', view: lazy('stock', 'workshopStock'), roles: WS },
  // stores
  { path: '/inbox', title: 'MRF Inbox', view: lazy('mrf', 'storeInbox'), roles: ['admin', 'store_user'] },
  { path: '/inbox/:id', title: 'Material Request', view: lazy('mrf', 'storeDetail'), roles: ['admin', 'store_user'] },
  { path: '/dcs', title: 'Delivery Challans', view: lazy('dc', 'list'), roles: ['admin', 'store_user'] },
  { path: '/dcs/:id', title: 'Delivery Challan', view: lazy('dc', 'detail'), roles: ['admin', 'store_user'] },
  { path: '/return-inbox', title: 'Return Inbox', view: lazy('returns', 'storeInbox'), roles: ['admin', 'store_user'] },
  { path: '/return-inbox/:id', title: 'Return Delivery Challan', view: lazy('returns', 'storeDetail'), roles: ['admin', 'store_user'] },
  { path: '/pi', title: 'Purchase Indents', view: lazy('purchase', 'piList'), roles: PURCH_ROLES },
  { path: '/pi/:id', title: 'Purchase Indent', view: lazy('purchase', 'piDetail'), roles: PURCH_ROLES },
  { path: '/po', title: 'Purchase Orders', view: lazy('purchase', 'poList'), roles: PURCH_ROLES },
  { path: '/po/:id', title: 'Purchase Order', view: lazy('purchase', 'poDetail'), roles: PURCH_ROLES },
  { path: '/grn', title: 'GRN', view: lazy('purchase', 'grnList'), roles: PURCH_ROLES },
  { path: '/grn/:id', title: 'Goods Receipt Note', view: lazy('purchase', 'grnDetail'), roles: PURCH_ROLES },
  { path: '/inwards', title: 'Stock Inward', view: lazy('stock', 'inwards'), roles: ['admin', 'store_user'] },
  // inventory
  { path: '/stock', title: 'Stock', view: lazy('stock', 'allStock'), roles: ['admin', 'store_user'] },
  { path: '/ledger', title: 'Stock Ledger', view: lazy('stock', 'ledger'), roles: OLD },
  // masters
  { path: '/products', title: 'Products', view: lazy('masters', 'products'), roles: ALL },
  { path: '/vehicles', title: 'Vehicles', view: lazy('masters', 'vehicles'), roles: OLD },
  { path: '/vendors', title: 'Vendor Master', view: lazy('admin', 'vendors'), roles: ['admin', ...PUR] },
  { path: '/employees', title: 'Employees', view: lazy('masters', 'employees'), roles: ['admin', ...WS] },
  // admin
  { path: '/workshops', title: 'Workshops', view: lazy('admin', 'workshops'), roles: ['admin'] },
  { path: '/stores', title: 'Stores', view: lazy('admin', 'stores'), roles: ['admin'] },
  { path: '/companies', title: 'Companies', view: lazy('admin', 'companies'), roles: ['admin'] },
  { path: '/departments', title: 'Departments', view: lazy('admin', 'departments'), roles: ['admin'] },
  { path: '/users', title: 'Users', view: lazy('admin', 'users'), roles: ['admin'] },
  { path: '/dropdowns', title: 'Dropdown Lists', view: lazy('admin', 'dropdowns'), roles: ['admin'] },
  { path: '/settings', title: 'Settings', view: lazy('admin', 'settings'), roles: ['admin'] },
  { path: '/storage', title: 'Storage & usage', view: lazy('admin', 'storage'), roles: ['admin'] },
  { path: '/audit', title: 'Audit Log', view: lazy('admin', 'audit'), roles: ['admin'] },
];
// Viewer: explicit read-only pages only (never administration pages); the admin can block more per role in Settings
const vGuard = (r, path) => !['viewer', 'workshop_head'].includes(r) || viewerCan(path) || path.startsWith('/wh');
// Controller = Administrator pages except Settings / Storage; Workshop Head = everything a Viewer sees (+ its own approvals page)
const widen = (roles, path) => { const r = new Set(roles); if (r.has('admin') && !['/settings', '/storage'].includes('/' + path.split('/')[1])) r.add('controller'); if (r.has('viewer')) r.add('workshop_head'); return [...r]; };
defineRoutes(ROUTES.map((x) => { const inV = VIEWER_PAGES.some(([p]) => p === '/' + x.path.split('/')[1]); const roles = widen(inV ? [...x.roles, 'viewer'] : x.roles, x.path); return inV ? { ...x, roles, guard: vGuard } : { ...x, roles }; }));

// asset pages appear once a BOV / RC Bin workshop exists; Workshop-module users never see them
const assetsOn = () => multiModule() && (!isWs() || wsModule(myWorkshopId()) !== 'workshop');
const NAV = [
  { title: 'Overview', items: [{ path: '/dashboard', label: 'Dashboard', icon: 'dashboard', roles: ALL }] },
  { title: 'Workshop', items: [
    { path: '/jobcards', label: 'Job Cards', icon: 'wrench', roles: ['admin', ...WS], badge: (c) => (c.jcDrafts || 0) + (c.jcApproval || 0) },
    { path: '/ojc', label: 'Outsourcing Job Cards', icon: 'truck', roles: ['admin', ...WS], badge: (c) => (c.ojcDrafts || 0) + (c.ojcApproval || 0) },
    { path: '/damaged', label: 'Damaged Products', icon: 'alert', roles: ['admin', ...WS] },
    { path: '/cjc', label: 'Consumable Job Cards', icon: 'layers', roles: ['admin', ...WS], badge: (c) => (c.cjcDrafts || 0) + (c.cjcApproval || 0) },
    { path: '/fjc', label: 'Facility Job Cards', icon: 'layers', roles: ['admin', ...WS], badge: (c) => (c.fjcDrafts || 0) + (c.fjcApproval || 0) },
    { path: '/sjc', label: 'Spare Job Cards', icon: 'layers', roles: ['admin', ...WS], badge: (c) => (c.sjcDrafts || 0) + (c.sjcApproval || 0) },
    { path: '/scrap', label: 'Scrap', icon: 'trash', roles: ['admin', ...WS], badge: (c) => c.scrapDrafts },
    { path: '/transfers', label: 'Stock Transfers', icon: 'truck', roles: ['admin', 'workshop_manager'], show: () => setting('enable_stock_transfer', false) === true, badge: (c) => c.stIn },
    { path: '/asset-moves', label: 'Asset Movement', icon: 'truck', roles: ['admin', ...WS], show: assetsOn, badge: (c) => c.assetIn },
    { path: '/vehicle-history', label: 'Vehicle History', icon: 'history', roles: ['admin', ...WS] },
    { path: '/mrfs', label: 'Material Requests', icon: 'clipboard', roles: ['admin', ...WS], badge: (c) => (c.mrfReturned || 0) + (c.closeReq || 0) + (c.holdJust || 0) },
    { path: '/receipts', label: 'Receive Materials', icon: 'packagePlus', roles: ['admin', ...WS], badge: (c) => c.receipts },
    { path: '/returns', label: 'Returns', icon: 'undo', roles: ['admin', ...WS], badge: (c) => c.queue },
    { path: '/scrap-inbox', label: 'Scrap Inbox', icon: 'trash', roles: ['admin', 'store_user'], badge: (c) => c.scrapInbox },
    { path: '/wh', label: 'Workshop Head', icon: 'shield', roles: ['workshop_head', 'admin'], badge: (c) => (c.whPending || 0) + (c.whJustified || 0) },
    { path: '/wstock', label: 'My Workshop Stock', icon: 'layers', roles: WS },
  ] },
  { title: 'Stores', items: [
    { path: '/inbox', label: 'MRF Inbox', icon: 'inbox', roles: ['admin', 'store_user'], badge: (c) => c.mrfInbox },
    { path: '/dcs', label: 'Delivery Challans', icon: 'truck', roles: ['admin', 'store_user'], badge: (c) => c.dcDrafts },
    { path: '/return-inbox', label: 'Return Inbox', icon: 'undo', roles: ['admin', 'store_user'], badge: (c) => c.rdcInbox },
    { path: '/inwards', label: 'Stock Inward', icon: 'download', roles: ['admin', 'store_user'], show: () => setting('enforce_store_stock', true) !== false && !purchaseOn() },
  ] },
  { title: 'Inventory', items: [
    { path: '/stock', label: 'Stock (All Locations)', icon: 'layers', roles: ['admin', 'store_user'] },
    { path: '/ledger', label: 'Stock Ledger', icon: 'history', roles: OLD },
  ] },
  { title: 'Purchase', items: [
    { path: '/pi', label: 'Purchase Indents', icon: 'clipboard', roles: PURCH_ROLES, show: () => purchaseOn() && (isAdmin() || isViewer() || isPurchase() || !!myDept()), badge: (c) => (c.piApproval || 0) + (c.piOpen || 0) },
    { path: '/po', label: 'Purchase Orders', icon: 'file', roles: PURCH_ROLES, show: () => purchaseOn() && (isAdmin() || isViewer() || isPurchase() || isStore() || !!myDept()), badge: (c) => c.poAction },
    { path: '/grn', label: 'Goods Receipt Notes', icon: 'packagePlus', roles: PURCH_ROLES, show: () => purchaseOn() && (isAdmin() || isViewer() || isPurchase() || isStore() || !!myDept()) },
  ] },
  { title: 'Reports', items: [{ path: '/reports', label: 'Reports', icon: 'download', roles: ALL }] },
  { title: 'Masters', items: [
    { path: '/products', label: 'Spare Parts', icon: 'package', roles: ALL },
    { path: '/vehicles', label: 'Vehicles', icon: 'truck', roles: OLD },
    { path: '/assets', label: 'Asset Master', icon: 'package', roles: ['admin', ...WS], show: assetsOn },
    { path: '/vendors', label: 'Vendor Master', icon: 'truck', roles: ['admin', ...PUR] },
    { path: '/employees', label: 'Employees', icon: 'users', roles: ['admin', ...WS] },
  ] },
  { title: 'Administration', items: [
    { path: '/workshops', label: 'Workshops', icon: 'factory', roles: ['admin'] },
    { path: '/stores', label: 'Stores', icon: 'store', roles: ['admin'] },
    { path: '/companies', label: 'Companies', icon: 'factory', roles: ['admin'] },
    { path: '/departments', label: 'Departments', icon: 'users', roles: ['admin'] },
    { path: '/users', label: 'Users', icon: 'user', roles: ['admin'] },
    { path: '/dropdowns', label: 'Dropdown Lists', icon: 'list', roles: ['admin'] },
    { path: '/settings', label: 'Settings', icon: 'sliders', roles: ['admin'] },
    { path: '/storage', label: 'Storage & usage', icon: 'database', roles: ['admin'] },
    { path: '/audit', label: 'Audit Log', icon: 'shield', roles: ['admin'] },
  ] },
];
NAV.forEach((g) => g.items.forEach((it) => { if (VIEWER_PAGES.some(([p]) => p === it.path) && !it.roles.includes('viewer')) it.roles = [...it.roles, 'viewer']; }));
NAV.forEach((g) => g.items.forEach((it) => { it.roles = widen(it.roles, it.path); }));
NAV.forEach((g) => g.items.forEach((it) => { const o = it.show; it.show = () => (!['viewer', 'workshop_head'].includes(role()) || viewerCan(it.path) || it.path === '/wh') && (!o || o()); }));

/* ------------------------------------------------------------------ boot */
async function boot() {
  if (!isConfigured()) return showSetup();
  try {
    const { data } = await sb.auth.getSession();
    if (!data.session) return showLogin();
    await enter();
  } catch (e) { console.error(e); showLogin(errMsg(e)); }
}

function showSetup() {
  clear(app).appendChild(h('div', { style: { minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '20px' } },
    h('div', { class: 'card', style: { maxWidth: '620px', padding: '28px' } },
      h('img', { src: 'assets/logo.png', style: { height: '56px', marginBottom: '16px' }, alt: '' }),
      h('h1', null, 'Almost there - connect Supabase'),
      h('p', { class: 'muted mt' }, 'Open ', h('code', null, 'js/config.js'), ' and paste your Supabase Project URL and anon key (Supabase → Project Settings → API). Then run the four SQL files in ', h('code', null, 'supabase/'), ' in order. The README has the full step-by-step guide.'))));
}

// Users sign in with a User ID; Supabase needs an e-mail, so we map it to a hidden internal address.
const toLoginEmail = (v) => { const s = String(v).trim().toLowerCase(); return s.includes('@') ? s : `${s}@wms.local`; };

function showLogin(message) {
  stopSession();
  document.body.classList.remove('nav-open');
  const email = inp({ type: 'text', placeholder: 'Your User ID', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true, autofocus: true });
  const pw = inp({ type: 'password', placeholder: 'Password', autocomplete: 'current-password', required: true });
  const eye = h('button', { type: 'button', class: 'btn icon sm ghost', style: { position: 'absolute', right: '4px', top: '4px' }, title: 'Show / hide password', onClick: () => { pw.type = pw.type === 'password' ? 'text' : 'password'; } }, icon('eye'));
  const err = h('div', { class: message ? 'banner warn' : 'hide', style: { marginBottom: '14px' } }, message ? [icon('alert'), h('div', null, message)] : null);
  const submit = h('button', { class: 'btn primary lg block', type: 'submit' }, 'Sign in');
  const form = h('form', { class: 'col', style: { gap: '16px' }, onSubmit: async (e) => {
    e.preventDefault(); submit.classList.add('loading'); err.className = 'hide';
    try {
      const { error } = await sb.auth.signInWithPassword({ email: toLoginEmail(email.value), password: pw.value });
      if (error) throw error;
      await enter();
    } catch (ex) {
      err.className = 'banner danger'; err.replaceChildren(icon('alert'), h('div', null, /Invalid login/i.test(ex.message) ? 'Incorrect User ID or password.' : errMsg(ex)));
    } finally { submit.classList.remove('loading'); }
  } },
  err, field('User ID', email), field('Password', h('div', { style: { position: 'relative' } }, pw, eye)), submit);
  const points = [['wrench', 'Job cards with man-hours and spares per vehicle'], ['clipboard', 'Material requests to stores, tracked end to end'], ['shield', 'Audit-proof ledger - nothing is ever overwritten'], ['zap', 'Live sync across every workshop and store']];
  clear(app).appendChild(h('div', { class: 'login-wrap' },
    h('div', { class: 'login-hero' },
      h('div', { class: 'logo-card' }, h('img', { src: 'assets/logo.png', alt: 'WMS' })),
      h('div', null, h('h2', null, 'Every repair, every spare, fully accounted for.'), h('p', null, 'Run your company vehicle workshops with one connected system for job cards, material requests, store issues and stock.'),
        h('div', { class: 'hero-points' }, points.map(([i, t]) => h('div', null, icon(i), t)))),
      h('div', { class: 'small', style: { color: '#8d9bb0' } }, `${CONFIG.APP_FULL_NAME}`)),
    h('div', { class: 'login-form-side' }, h('div', { class: 'login-card' },
      h('div', { class: 'logo-mobile' }, h('img', { src: 'assets/logo.png', alt: 'WMS' })),
      h('h1', null, 'Welcome back'), h('p', { class: 'muted', style: { margin: '4px 0 22px' } }, 'Sign in to continue to your workspace.'), form,
      h('p', { class: 'small muted mt-lg' }, 'Forgot your password? Ask your administrator to reset it.')))));
}

// A user whose password was set by the administrator must choose their own before entering the app
function forcePasswordChange(p) {
  return new Promise((resolve) => {
    const a = inp({ type: 'password', placeholder: 'New password (min 8 characters)', autocomplete: 'new-password', autofocus: true });
    const b = inp({ type: 'password', placeholder: 'Confirm new password', autocomplete: 'new-password' });
    const err = h('div', { class: 'hide', style: { marginBottom: '14px' } });
    const submit = h('button', { class: 'btn primary lg block', type: 'submit' }, 'Save new password & continue');
    const form = h('form', { class: 'col', style: { gap: '16px' }, onSubmit: async (e) => {
      e.preventDefault(); err.className = 'hide';
      try {
        if (a.value.length < 8) throw new Error('Password must be at least 8 characters');
        if (a.value !== b.value) throw new Error('Passwords do not match');
        submit.classList.add('loading');
        const { error } = await sb.auth.updateUser({ password: a.value }); if (error) throw error;
        const { error: e2 } = await sb.rpc('clear_must_change'); if (e2) throw e2;
        resolve(true);
      } catch (ex) { err.className = 'banner danger'; err.replaceChildren(icon('alert'), h('div', null, errMsg(ex))); }
      finally { submit.classList.remove('loading'); }
    } }, err, field('New password', a, { required: true }), field('Confirm new password', b, { required: true }), submit,
    h('button', { class: 'btn ghost block', type: 'button', onClick: async () => { await sb.auth.signOut(); resolve(false); showLogin(); } }, 'Cancel and sign out'));
    clear(app).appendChild(h('div', { style: { minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '20px' } },
      h('div', { class: 'card', style: { maxWidth: '440px', width: '100%', padding: '28px' } },
        h('img', { src: 'assets/logo.png', style: { height: '48px', marginBottom: '16px' }, alt: '' }),
        h('h1', null, 'Set your new password'), h('p', { class: 'muted', style: { margin: '6px 0 18px' } }, `Hello ${p.full_name.split(' ')[0]}, you signed in with a temporary password given by the administrator. Please choose your own password to continue.`), form)));
  });
}

async function enter() {
  const { data: u } = await sb.auth.getUser();
  if (!u.user) return showLogin();
  S.user = u.user;
  const { data: p, error } = await sb.from('profiles').select('*').eq('id', u.user.id).maybeSingle();
  if (error) throw error;
  if (!p || !p.active) { await sb.auth.signOut(); return showLogin(!p ? 'Your login is not linked to a WMS profile yet. Please contact the administrator.' : 'Your account has been deactivated.'); }
  if (p.must_change_password) { const ok = await forcePasswordChange(p); if (!ok) return; p.must_change_password = false; }
  S.profile = p; if (['viewer', 'workshop_head'].includes(p.role)) lockDownViewer();
  clear(app).appendChild(h('div', { style: { display: 'grid', placeItems: 'center', minHeight: '100vh' } }, h('div', { class: 'muted' }, `${greeting()}, ${p.full_name.split(' ')[0]} - loading your workspace…`)));
  await loadMasters();
  buildShell();
  startSession((msg) => showLogin(msg));
  subscribeLive();
  refreshBadges();
  startNotify(setBell);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reloadNotify(); });
  if (!location.hash || location.hash === '#/') location.hash = '#/dashboard';
  startRouter({ outlet: $('#outlet'), setTitle, afterRoute: highlightNav });
}

/* ------------------------------------------------------------------ shell */
let counts = {};
function scopeLabel() {
  if (seesAll()) return 'All workshops & stores';
  if (isWs()) return myWorkshopIds().map((i) => wsName(i)).join(', ');
  return myStoreIds().map((i) => storeName(i)).join(', ');
}
function setTitle(t, sub) {
  const el = $('#top-title'); if (!el) return;
  el.textContent = t || ''; $('#top-sub').textContent = sub || scopeLabel();
  document.title = `${t ? t + ' · ' : ''}WMS`;
}
function buildShell() {
  const me = S.profile;
  const nav = h('nav', { class: 'nav', id: 'nav' });
  NAV.forEach((g) => {
    const items = g.items.filter((i) => i.roles.includes(me.role) && (!i.show || i.show()));
    if (!items.length) return;
    nav.appendChild(h('div', { class: 'nav-group' }, h('div', { class: 'nav-title' }, g.title),
      items.map((i) => h('a', { href: '#' + i.path, 'data-path': i.path, onClick: () => document.body.classList.remove('nav-open') }, icon(i.icon), h('span', null, i.label), h('span', { class: 'count hide', 'data-badge': i.path })))));
  });
  const dark = () => document.documentElement.getAttribute('data-theme') === 'dark';
  const themeBtn = h('button', { class: 'btn icon ghost', title: 'Light / dark mode', onClick: () => {
    const t = dark() ? 'light' : 'dark'; document.documentElement.setAttribute('data-theme', t); try { localStorage.setItem('wms-theme', t); } catch { /* ignore */ }
    themeBtn.replaceChildren(icon(dark() ? 'sun' : 'moon'));
  } }, icon(dark() ? 'sun' : 'moon'));
  const bell = h('button', { class: 'btn icon ghost bell', title: 'Notifications & pending work', onClick: () => showBell(bell) }, icon('bell'), h('span', { class: 'n hide', id: 'bell-n' }));
  const chip = h('div', { class: 'user-chip', onClick: () => userMenu(chip) }, h('div', { class: 'avatar' }, initials(me.full_name)),
    h('div', { class: 'who' }, h('b', null, me.full_name), h('span', null, roleLabel(me.role, me.workshop_id))), icon('chevDown', 14));
  const live = h('div', { class: 'side-foot' }, h('span', { class: 'dot', id: 'live-dot' }), h('span', { id: 'live-txt' }, 'Live sync connecting…'));

  clear(app).appendChild(h('div', { class: 'shell' },
    h('aside', { class: 'sidebar' }, h('div', { class: 'brand' }, h('div', { class: 'brand-card' }, h('img', { src: 'assets/logo.png', alt: 'WMS' }))), nav, live),
    h('div', { class: 'backdrop', onClick: () => document.body.classList.remove('nav-open') }),
    h('div', { class: 'main' },
      h('header', { class: 'topbar' },
        h('button', { class: 'btn icon ghost menu-btn', 'aria-label': 'Menu', onClick: () => document.body.classList.toggle('nav-open') }, icon('menu')),
        h('button', { class: 'btn ghost back-btn', id: 'back-btn', title: 'Back to the previous page', onClick: goBack }, icon('chevLeft'), h('span', null, 'Back')),
        h('div', { class: 'title' }, h('h1', { id: 'top-title' }), h('div', { class: 'sub', id: 'top-sub' })),
        h('div', { class: 'list-nav', id: 'list-nav' }),
        h('div', { class: 'top-actions' }, placeSwitch(me), themeBtn, bell, chip)),
      h('main', { id: 'outlet' })),
    bottomNav(me)));
}
// a user linked to several workshops / stores chooses where NEW documents are created (lists show all of them)
function placeSwitch(me) {
  const ws = isWs(); const ids = ws ? myWorkshopIds() : isStore() ? myStoreIds() : [];
  if (ids.length < 2) return null;
  const cur = ws ? myWorkshopId() : myStoreId();
  const sel = h('select', { class: 'inp', style: { maxWidth: '190px', height: '34px', padding: '0 8px' }, title: 'New documents are created for this ' + (ws ? 'workshop' : 'store') + '. Lists show all your places.',
    onChange: act(async () => {
      try { await rpc('set_working_place', ws ? { p_workshop: sel.value } : { p_store: sel.value }); toast('Now working in ' + (ws ? wsName(sel.value) : storeName(sel.value))); setTimeout(() => location.reload(), 400); } catch (e) { sel.value = cur; throw e; }
    }) }, ids.map((i) => h('option', { value: i, selected: i === cur }, (ws ? wsName(i) : storeName(i)))));
  return h('div', { class: 'row', style: { gap: '6px', alignItems: 'center' } }, h('span', { class: 'small muted' }, 'Working in'), sel);
}
// phone-style tab bar (hidden on desktop by CSS)
function bottomNav(me) {
  const pick = { admin: ['/dashboard', '/jobcards', '/stock', '/damaged'], workshop_manager: ['/dashboard', '/jobcards', '/mrfs', '/receipts'], workshop_supervisor: ['/dashboard', '/jobcards', '/mrfs', '/receipts'], store_user: ['/dashboard', '/inbox', '/dcs', '/inwards'], dept_user: ['/dashboard', '/pi', '/po', '/grn'], dept_manager: ['/dashboard', '/pi', '/po', '/grn'], purchase_user: ['/dashboard', '/pi', '/po', '/grn'], purchase_manager: ['/dashboard', '/pi', '/po', '/grn'], viewer: ['/dashboard', '/jobcards', '/stock', '/damaged'], workshop_head: ['/dashboard', '/wh', '/mrfs', '/stock'], controller: ['/dashboard', '/jobcards', '/stock', '/damaged'] }[me.role] || ['/dashboard'];
  const items = NAV.flatMap((g) => g.items).filter((i) => pick.includes(i.path) && i.roles.includes(me.role)).sort((a, b) => pick.indexOf(a.path) - pick.indexOf(b.path));
  const short = { '/dashboard': 'Home', '/jobcards': 'Job Cards', '/mrfs': 'Requests', '/receipts': 'Receive', '/inbox': 'MRF Inbox', '/dcs': 'Challans', '/inwards': 'Inwards', '/stock': 'Stock', '/damaged': 'Damaged', '/pi': 'Indents', '/po': 'Orders', '/grn': 'GRN' };
  return h('nav', { class: 'bottom-nav', id: 'bottom-nav' },
    items.map((i) => h('a', { href: '#' + i.path, 'data-path': i.path }, icon(i.icon), short[i.path] || i.label, h('span', { class: 'bn hide', 'data-bbadge': i.path }))),
    h('button', { type: 'button', onClick: () => document.body.classList.toggle('nav-open') }, icon('menu'), 'More'));
}
function paintNav() {
  const b = $('#back-btn'); if (b) b.classList.toggle('hide', !showBack());
  const el = $('#list-nav'); if (!el) return; clear(el);
  const n = listNav(); if (!n) return;
  el.append(h('button', { class: 'btn sm', disabled: !n.hasPrev, title: 'Previous in this list', onClick: () => stepList(-1) }, icon('chevLeft'), h('span', null, 'Prev')),
    h('span', { class: 'ln-pos' }, `${n.i + 1} / ${n.total}`),
    h('button', { class: 'btn sm', disabled: !n.hasNext, title: 'Next in this list', onClick: () => stepList(1) }, h('span', null, 'Next'), icon('chevRight')));
}
onNav(paintNav);
function highlightNav(path) {
  paintNav();
  document.querySelectorAll('#bottom-nav a').forEach((a) => { const p = a.dataset.path; a.classList.toggle('active', path === p || path.startsWith(p + '/')); });
  document.querySelectorAll('#nav a').forEach((a) => {
    const p = a.dataset.path; a.classList.toggle('active', path === p || path.startsWith(p + '/'));
  });
}
async function refreshBadges() {
  try { counts = await pendingCounts(); } catch { return; }
  NAV.forEach((g) => g.items.forEach((i) => {
    const el = document.querySelector(`[data-badge="${i.path}"]`); if (!el || !i.badge) return;
    const n = i.badge(counts) || 0; el.textContent = n > 99 ? '99+' : n; el.classList.toggle('hide', !n);
    const bb = document.querySelector(`[data-bbadge="${i.path}"]`); if (bb && i.badge) { const n2 = i.badge(counts) || 0; bb.textContent = n2 > 99 ? '99+' : n2; bb.classList.toggle('hide', !n2); }
  }));
  setBell();
}
const BELL = {
    sjcDrafts: ['Draft spare job cards', '/sjc', 'layers'], sjcApproval: ['Spare job cards awaiting approval', '/sjc?tab=completed', 'checkCircle'], scrapDrafts: ['Draft scrap DCs', '/scrap?tab=dcs', 'trash'], scrapInbox: ['Scrap DCs waiting for acceptance', '/scrap-inbox', 'trash'], stIn: ['Stock transfers waiting for acceptance', '/transfers', 'truck'],
    fjcDrafts: ['Draft facility job cards', '/fjc', 'layers'], fjcApproval: ['Facility job cards awaiting approval', '/fjc?tab=completed', 'checkCircle'],
    cjcDrafts: ['Draft consumable job cards', '/cjc', 'layers'], cjcApproval: ['Consumable job cards awaiting approval', '/cjc?tab=completed', 'checkCircle'],
    ojcDrafts: ['Draft outsourcing job cards', '/ojc', 'truck'], ojcApproval: ['Outsourcing job cards awaiting approval', '/ojc?tab=completed', 'checkCircle'],
    jcDrafts: ['Draft job cards', '/jobcards', 'wrench'], jcApproval: ['Job cards awaiting your approval', '/jobcards?tab=completed', 'checkCircle'],
    mrfReturned: ['MRFs returned by stores', '/mrfs?tab=returned', 'clipboard'], receipts: ['Deliveries to acknowledge', '/receipts', 'packagePlus'],
    queue: ['Items in return queue', '/returns', 'undo'], mrfInbox: ['MRFs waiting for issue', '/inbox', 'inbox'],
    dcDrafts: ['Draft delivery challans', '/dcs?tab=draft', 'truck'], rdcInbox: ['Returns waiting for review', '/return-inbox', 'undo'],
    closeReq: ['Store closure requests to answer', '/mrfs', 'ban'], holdJust: ['Held MRFs needing your justification', '/mrfs', 'shield'],
    whPending: ['MRFs awaiting your approval', '/wh', 'shield'], whJustified: ['Held MRFs with a justification to review', '/wh', 'shield'],
    piApproval: ['Purchase indents to approve / correct', '/pi', 'clipboard'], piOpen: ['Approved indents to process', '/pi', 'clipboard'], poAction: ['Purchase orders needing action', '/po', 'file'],
};
function setBell() {
  const total = Object.entries(counts).reduce((a, [k, n]) => a + (BELL[k] ? (n || 0) : 0), 0) + unreadCount();
  const b = $('#bell-n'); if (b) { b.textContent = total > 99 ? '99+' : total; b.classList.toggle('hide', !total); }
}
function showBell(anchor) {
  const L = BELL;
  const items = Object.entries(counts).filter(([k, n]) => n > 0 && L[k]).map(([k, n]) => h('a', { class: 'item', href: '#' + L[k][1], onClick: closePopovers }, icon(L[k][2]), h('span', { class: 'grow' }, L[k][0]), h('b', null, n)));
  popover(anchor, h('div', null, notificationsBlock(closePopovers), h('div', { class: 'head' }, h('b', null, 'Pending work')), items.length ? items : h('div', { class: 'muted', style: { padding: '16px', textAlign: 'center' } }, 'You are all caught up 🎉')), { width: 320 });
}
function userMenu(anchor) {
  const me = S.profile;
  popover(anchor, h('div', null,
    h('div', { class: 'head' }, h('b', null, me.full_name), h('div', { class: 'small muted' }, me.username || me.email), h('div', { class: 'small muted' }, `${roleLabel(me.role, me.workshop_id)} · ${scopeLabel()}`)),
    h('button', { class: 'item', onClick: () => { closePopovers(); changePassword(); } }, icon('key'), 'Change password'),
    h('button', { class: 'item', onClick: () => { closePopovers(); doLogout(); } }, icon('logout'), 'Sign out')));
}
function changePassword() {
  const a = inp({ type: 'password', autocomplete: 'new-password' }); const b = inp({ type: 'password', autocomplete: 'new-password' });
  const m = modal({ title: 'Change password', content: h('div', { class: 'col' }, field('New password (min 8 characters)', a, { required: true }), field('Confirm new password', b, { required: true })),
    foot: [h('button', { class: 'btn', onClick: () => m.close() }, 'Cancel'), h('button', { class: 'btn primary', onClick: act(async () => {
      if (a.value.length < 8) throw new Error('Password must be at least 8 characters');
      if (a.value !== b.value) throw new Error('Passwords do not match');
      const { error } = await sb.auth.updateUser({ password: a.value }); if (error) throw error;
      toast('Password updated'); m.close();
    }) }, 'Update password')] });
}

/* ------------------------------------------------------------------ live sync */
let channel = null;
function subscribeLive() {
  if (channel) sb.removeChannel(channel);
  // With thousands of changes a day, refreshing on every event would hammer the database: refresh at most once every 8 seconds.
  let lastRun = 0; let pending = null;
  const doRefresh = () => {
    pending = null; lastRun = Date.now();
    refreshBadges();
    const v = currentView();
    if (v && v.refresh && !v.isForm) v.refresh().catch?.(() => {});
    else if (v && v.liveNotice) v.liveNotice();
  };
  const bump = () => { if (pending) return; pending = setTimeout(doRefresh, Math.max(800, 8000 - (Date.now() - lastRun))); };
  channel = sb.channel('wms-live');
  ['job_cards', 'consumable_jcs', 'mrfs', 'mrf_lines', 'mrf_hold_notes', 'delivery_challans', 'return_dcs', 'stock_balances', 'return_queue', 'scrap_dcs', 'asset_dcs', 'assets', 'stock_transfers', 'purchase_indents', 'purchase_orders'].forEach((t) => channel.on('postgres_changes', { event: '*', schema: 'public', table: t }, bump));
  channel.subscribe((status) => {
    const dot = $('#live-dot'), txt = $('#live-txt'); if (!dot) return;
    const ok = status === 'SUBSCRIBED'; dot.classList.toggle('off', !ok); txt.textContent = ok ? 'Live sync · connected' : 'Live sync · reconnecting…';
  });
}

sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') stopNotify(); if (ev === 'SIGNED_OUT' && S.profile) { S.profile = null; showLogin(); } });
window.addEventListener('beforeunload', () => { try { unlockAll(); } catch { /* ignore */ } });
boot();
