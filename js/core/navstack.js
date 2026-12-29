// In-app navigation memory: Back button (returns to the same tab) and Previous / Next inside a list
const cur = () => location.hash || '#/dashboard';
const pathOf = (hash) => (hash.slice(1) || '/dashboard').split('?')[0];
const stack = [cur()]; let replacing = false; let pending = null; let list = null; const subs = new Set();

function matchIdx(path) {
  if (!list) return -1;
  const re = new RegExp('^' + list.tpl.split('{id}').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([^/]+)') + '/?$');
  const m = path.match(re); if (!m) return -1;
  return list.ids.indexOf(decodeURIComponent(m[1]));
}
window.addEventListener('hashchange', () => {
  const hsh = cur();
  if (replacing) { stack[stack.length - 1] = hsh; replacing = false; }
  else if (stack.length > 1 && stack[stack.length - 2] === hsh) stack.pop();
  else if (stack[stack.length - 1] !== hsh) stack.push(hsh);
  const path = pathOf(hsh);
  if (pending && Date.now() - pending.at < 4000) {
    const segs = path.split('/'); const i = segs.indexOf(String(pending.clicked));
    if (i > 0) { segs[i] = '{id}'; list = { ids: pending.ids.map(String), tpl: segs.join('/') }; }
  }
  pending = null;
  if (list && matchIdx(path) < 0) list = null;
  subs.forEach((f) => f());
});

export const onNav = (f) => subs.add(f);
export const markRowClick = (ids, clicked) => { pending = { ids, clicked, at: Date.now() }; };
export const showBack = () => pathOf(cur()) !== '/dashboard';
export function goBack() {
  if (stack.length > 1) { history.back(); return; }
  const segs = pathOf(cur()).split('/'); location.hash = segs.length > 2 ? '#/' + segs[1] : '#/dashboard';
}
// change the URL without adding a history entry (keeps Back working)
export function replaceHash(hsh) { history.replaceState(null, '', hsh); stack[stack.length - 1] = hsh; }
export function setTabInHash(key) {
  const [p, qs] = cur().slice(1).split('?'); const q = new URLSearchParams(qs || ''); q.set('tab', key); replaceHash('#' + p + '?' + q);
}
export function listNav() {
  const i = matchIdx(pathOf(cur())); if (i < 0) return null;
  return { i, total: list.ids.length, hasPrev: i > 0, hasNext: i < list.ids.length - 1 };
}
export function stepList(d) {
  const n = listNav(); if (!n) return; const j = n.i + d; if (j < 0 || j >= list.ids.length) return;
  const target = '#' + list.tpl.replace('{id}', encodeURIComponent(list.ids[j]));
  if (target === cur()) return; replacing = true; location.replace(target);
}
