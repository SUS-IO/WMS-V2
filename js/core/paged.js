// Helpers for lists that read ONE page at a time from the database (large tables).
import { rpc } from './api.js';
import { h, btn, inp } from './ui.js';
import { toDateInput } from './format.js';

export const DEFAULT_DAYS = 183;   // about 6 months

const startIso = (d) => new Date(`${d}T00:00:00`).toISOString();
const nextDayIso = (d) => { const x = new Date(`${d}T00:00:00`); x.setDate(x.getDate() + 1); return x.toISOString(); };

/**
 * From / To date bar. Only "dated" tabs use it; the bar is hidden on the others (open work is always shown in full).
 * range() => { from: ISO, to: ISO (exclusive) } or null when the bar is empty/hidden
 */
export function rangeBar({ days = DEFAULT_DAYS, onApply, label = 'Show records from' }) {
  const to = inp({ type: 'date', value: toDateInput(new Date()) });
  const from = inp({ type: 'date', value: toDateInput(new Date(Date.now() - days * 86400000)) });
  const hint = h('span', { class: 'hint' });
  const apply = () => { if (from.value && to.value && from.value > to.value) { const t = from.value; from.value = to.value; to.value = t; } onApply && onApply(); };
  const el = h('div', { class: 'range-bar' },
    h('div', { class: 'field' }, h('label', null, label), from), h('div', { class: 'field' }, h('label', null, 'to'), to),
    btn('Show', { cls: 'sm primary', icon: 'search', onClick: apply }), hint);
  [from, to].forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') apply(); }));
  return {
    el,
    show(on, note = '') { el.style.display = on ? '' : 'none'; hint.textContent = note; },
    range: () => (el.style.display === 'none' || !from.value || !to.value ? null : { from: startIso(from.value), to: nextDayIso(to.value) }),
    /** apply the date range to a query on column `col` */
    apply(q, col) { const r = el.style.display === 'none' || !from.value || !to.value ? null : { from: startIso(from.value), to: nextDayIso(to.value) }; return r ? q.gte(col, r.from).lt(col, r.to) : q; },
    setDays(n) { from.value = toDateInput(new Date(Date.now() - n * 86400000)); to.value = toDateInput(new Date()); },
  };
}

// Search box text -> ids of matching documents (document number or vehicle). Needs 3+ characters.
export const MIN_SEARCH = 3;
export async function searchIds(kind, q) {
  const t = (q || '').trim();
  if (t.length < MIN_SEARCH) return null;   // null = no search
  const ids = await rpc('doc_search', { p_kind: kind, p_q: t, p_limit: 100 });
  return Array.isArray(ids) ? ids : [];
}
/** order a query by the column the table asked for (a whitelist), default newest first */
export function orderBy(query, sort, fallback = 'created_at') {
  const useSort = !!(sort && sort.sk); const col = useSort ? sort.sk : fallback; const asc = useSort ? sort.dir === 'asc' : false;
  let q = query.order(col, { ascending: asc });
  if (col !== 'id') q = q.order('id', { ascending: asc });
  return q;
}
/** kept for readability at call sites: the table already passes { key, dir, sk } */
export const sortOf = (sort) => sort;

/** exact counts for the small "working" tabs only (drafts, open, awaiting approval ...) */
export async function countOf(builder) { const { count, error } = await builder; if (error) throw error; return count || 0; }

