// Data table: search, filters, sortable sticky header, pagination, CSV export, selection, mobile cards
import { h, icon, clear, hl, emptyState, searchInput, toast } from './ui.js';
import { selectBox } from './select.js';
import { markRowClick } from './navstack.js';
import { cmp, downloadFile, toCSV, debounce, fmtDay } from './format.js';

/**
 * dataTable({
 *   columns:[{key,label,value?(row),render?(row,q),num?,sortable?=true,exportable?=true,cls?,sticky?}],
 *   rows, rowKey='id', filters:[{key,label,options?,value?(row),test?(row,val)}],
 *   defaultSort:{key,dir}, pageSize=25, rowClass?(row), onRowClick?(row), empty:{...},
 *   exportName, toolbar:[nodes], footer?(rows)=>Node, selectable, onSelect?(ids), flush
 * }) => { el, setRows, getRows, getView, selected(), clearSelection(), refresh() }
 *
 * SERVER MODE (large tables): pass  server: { fetch: async ({from, to, q, sort, filters}) => rows[] }
 *   The table then asks the database for ONE page at a time (search, filters and sorting happen there).
 *   `fetch` returns up to (to-from+1) rows; the table asks for one extra row to know if a Next page exists.
 *   Columns that the database can sort carry  sk:'db_column'  - other columns sort only the visible page.
 *   Extra API: reload() (re-read the current page), reset() (back to page 1 and reload).
 */
export function dataTable(opts) {
  const o = { rowKey: 'id', pageSize: 25, filters: [], toolbar: [], ...opts };
  let rows = o.rows || [];
  let q = ''; let sort = o.defaultSort ? { ...o.defaultSort } : null; let page = 1; let size = o.pageSize;
  const srv = o.server || null; let hasMore = false; let loading = false; let loadErr = null; let seq = 0;
  const fvals = {}; const sel = new Set();
  // ---- group by date (with a record count per day); the choice is remembered per page
  const gKey = `wms.grp.${(location.hash || '').slice(1).split('?')[0].split('/')[1] || ''}.${o.exportName || ''}`;
  const dayOf = (v) => { if (v === null || v === undefined || v === '') return ''; const d = new Date(v); if (Number.isNaN(d.getTime())) return ''; return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const dateCols = o.noGroup ? [] : o.columns.filter((c) => !c.hidden && (c.date || /(_at|_date|_on)$|^ts$|^date$/.test(c.key)));
  let grp = null; try { const g = localStorage.getItem(gKey); if (g && dateCols.some((c) => c.key === g)) grp = g; } catch { /* ignore */ }
  const collapsed = new Set();

  const cols = o.columns.filter((c) => !c.hidden);
  const val = (c, r) => (c.value ? c.value(r) : r[c.key]);
  const searchText = (r) => (o.searchText ? o.searchText(r) : cols.map((c) => { const v = val(c, r); return v === null || v === undefined ? '' : String(v); }).join(' ')).toLowerCase();

  const search = searchInput({ placeholder: o.searchPlaceholder || 'Search...', onInput: debounce((e) => { q = e.target.value; page = 1; srv ? reload() : draw(); }, srv ? 450 : 180) });
  const filterEls = o.filters.map((f) => {
    const sb = selectBox({ options: [], placeholder: f.label, small: true, onChange: (v) => { fvals[f.key] = v; page = 1; srv ? reload() : draw(); } });
    sb._f = f; return sb;
  });
  const refreshFilterOptions = () => filterEls.forEach((sb) => {
    const f = sb._f;
    let op = typeof f.options === 'function' ? f.options(rows) : f.options;
    if (!op) {
      const set = new Set(rows.map((r) => (f.value ? f.value(r) : r[f.key])).filter((v) => v !== null && v !== undefined && v !== ''));
      op = [...set].sort(cmp).map((v) => ({ value: v, label: String(v) }));
    }
    sb.setOptions(op, true);
  });

  const grpSel = dateCols.length ? selectBox({ options: dateCols.map((c) => ({ value: c.key, label: c.label || c.key })), value: grp, placeholder: 'Group by date', small: true, onChange: (v) => { grp = v || null; collapsed.clear(); page = 1; try { grp ? localStorage.setItem(gKey, grp) : localStorage.removeItem(gKey); } catch { /* ignore */ } draw(); } }) : null;
  if (grpSel) grpSel.style.minWidth = '150px';
  const exportBtn = o.exportName !== false ? h('button', { class: 'btn sm', onClick: () => exportCSV(), title: 'Download as CSV' }, icon('download'), 'Export') : null;
  const toolbar = h('div', { class: 'toolbar' }, h('div', { class: 'search' }, search),
    filterEls.length ? h('div', { class: 'filters' }, filterEls) : null,
    h('div', { class: 'spacer' }, o.toolbar, grpSel, exportBtn));
  const tbody = h('tbody'); const thead = h('thead'); const tfoot = h('tfoot');
  const table = h('table', { class: `dt${o.stack === false ? '' : ' stack'}` }, thead, tbody, tfoot);
  const wrap = h('div', { class: `table-wrap${o.autoHeight ? ' auto' : ''}` }, table);
  tbody.addEventListener('click', (ev) => { const tr = ev.target.closest('tr'); if (tr && tr._rk !== undefined) markRowClick(view().map((x) => x[o.rowKey]), tr._rk); }, true);
  const info = h('div', { class: 'small' }); const pager = h('div', { class: 'pager' });
  const foot = h('div', { class: 'table-foot' }, info, pager);
  const el = h('div', { class: o.flush === false ? 'card' : '' }, o.hideToolbar ? null : toolbar, wrap, o.hideFooter ? null : foot);
  if (o.flush !== false) { /* embedded in card by caller */ }

  const view = () => {
    let r = rows;
    if (srv) { /* the database already searched and filtered this page */ } else {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length) r = r.filter((x) => { const s = searchText(x); return terms.every((t) => s.includes(t)); });
    o.filters.forEach((f) => {
      const v = fvals[f.key]; if (v === null || v === undefined || v === '') return;
      r = r.filter((x) => (f.test ? f.test(x, v) : String(f.value ? f.value(x) : x[f.key]) === String(v)));
    });
    }
    const gc = grp ? cols.find((x) => x.key === grp) : null;
    const sc0 = sort ? cols.find((x) => x.key === sort.key) : null;
    const sc = srv && sc0 && sc0.sk ? null : sc0;   // server-sorted columns arrive already in order
    if (gc || sc) {
      const gd = sc && sc.key === grp && sort.dir === 'asc' ? 1 : -1; const d = sc && sort.dir === 'desc' ? -1 : 1;
      r = [...r].sort((a, b) => {
        const x = gc ? gd * cmp(dayOf(val(gc, a)), dayOf(val(gc, b))) : 0; if (x) return x;
        if (!sc) return 0; return (gc && sc.key === grp ? gd : d) * cmp(val(sc, a), val(sc, b));
      });
    }
    return r;
  };

  function drawHead() {
    clear(thead);
    const tr = h('tr');
    if (o.selectable) {
      const all = h('input', { type: 'checkbox', title: 'Select all', onChange: (e) => { const v = view(); v.forEach((r) => (e.target.checked ? sel.add(r[o.rowKey]) : sel.delete(r[o.rowKey]))); draw(); o.onSelect && o.onSelect([...sel]); } });
      all.id = 'sel-all'; tr.appendChild(h('th', { style: { width: '40px' } }, all));
    }
    cols.forEach((c) => {
      const s = c.sortable !== false;
      const sorted = sort && sort.key === c.key;
      tr.appendChild(h('th', { class: `${s ? 'sortable' : ''}${sorted ? ' sorted' : ''}${c.num ? ' num' : ''}${c.sticky ? ' sticky-l' : ''} ${c.cls || ''}`, onClick: s ? () => {
        if (!sort || sort.key !== c.key) sort = { key: c.key, dir: 'asc' }; else if (sort.dir === 'asc') sort = { key: c.key, dir: 'desc' }; else sort = o.defaultSort && srv ? { ...o.defaultSort } : null;
        if (srv && (c.sk || (o.defaultSort && sort && sort.key === o.defaultSort.key))) { page = 1; reload(); return; }
        draw();
      } : null }, c.label, s ? h('span', { class: 'sort' }, icon(sorted ? (sort.dir === 'asc' ? 'chevUp' : 'chevDown') : 'updown')) : null));
    });
    thead.appendChild(tr);
  }

  function draw() {
    refreshAll = false;
    drawHead();
    const all = view();
    const total = all.length; const pages = srv ? 1 : Math.max(1, Math.ceil(total / size));
    if (!srv && page > pages) page = pages;
    const slice = srv ? all : all.slice((page - 1) * size, page * size);
    wrap.classList.toggle('is-loading', loading);
    clear(tbody);
    if (loadErr) {
      tbody.appendChild(h('tr', null, h('td', { colspan: cols.length + (o.selectable ? 1 : 0), style: { padding: 0 }, 'data-label': '' },
        emptyState({ icon: 'alert', title: 'Could not load this list', text: loadErr, action: h('button', { class: 'btn sm primary', onClick: () => reload() }, 'Try again') }))));
    } else if (!slice.length) {
      const e = o.empty || {};
      const filtered = srv ? !!(q || Object.values(fvals).some((v) => v) || (o.isFiltered && o.isFiltered())) : rows.length;
      tbody.appendChild(h('tr', null, h('td', { colspan: cols.length + (o.selectable ? 1 : 0), style: { padding: 0 }, 'data-label': '' },
        emptyState({ icon: e.icon || 'inbox', title: loading ? 'Loading...' : filtered ? 'No matching records' : (e.title || 'No records yet'), text: loading ? '' : filtered ? 'Try changing the search, filters or dates.' : (e.text || ''), action: filtered ? null : e.action }))));
    }
    const gcol = grp ? cols.find((x) => x.key === grp) : null; let lastDay = null;
    const dayCount = new Map(); if (gcol) all.forEach((r) => { const k = dayOf(val(gcol, r)); dayCount.set(k, (dayCount.get(k) || 0) + 1); });
    slice.forEach((r) => {
      if (gcol) {
        const dk = dayOf(val(gcol, r));
        if (dk !== lastDay) {
          lastDay = dk; const n = dayCount.get(dk) || 0; const open = !collapsed.has(dk);
          tbody.appendChild(h('tr', { class: 'grp-row', onClick: () => { open ? collapsed.add(dk) : collapsed.delete(dk); draw(); } },
            h('td', { colspan: cols.length + (o.selectable ? 1 : 0), 'data-label': '' }, h('span', { class: 'grp-caret' }, icon(open ? 'chevDown' : 'chevRight')),
              h('b', null, dk ? fmtDay(new Date(`${dk}T00:00:00`)) : 'No date'), h('span', { class: 'grp-count' }, `${n} record${n === 1 ? '' : 's'}`))));
        }
        if (collapsed.has(dk)) return;
      }
      const tr = h('tr', { class: `${o.onRowClick ? 'clickable ' : ''}${o.rowClass ? o.rowClass(r) || '' : ''}`, onClick: o.onRowClick ? (ev) => { if (ev.target.closest('button, a, input, .select, label')) return; o.onRowClick(r); } : null });
      tr._rk = r[o.rowKey];
      if (o.selectable) {
        tr.appendChild(h('td', { 'data-label': '' }, h('input', { type: 'checkbox', checked: sel.has(r[o.rowKey]), onChange: (e) => { e.target.checked ? sel.add(r[o.rowKey]) : sel.delete(r[o.rowKey]); o.onSelect && o.onSelect([...sel]); } })));
      }
      cols.forEach((c) => {
        const td = h('td', { class: `${c.num ? 'num ' : ''}${c.sticky ? 'sticky-l ' : ''}${c.cls || ''}`, 'data-label': c.label || '' });
        if (c.render) { const out = c.render(r, q); if (out !== null && out !== undefined) (out instanceof Node ? td.appendChild(out) : td.append(String(out))); }
        else { const v = val(c, r); td.appendChild(q && typeof v === 'string' ? hl(v, q) : document.createTextNode(v === null || v === undefined || v === '' ? '—' : String(v))); }
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    clear(tfoot);
    if (o.footer && total) { const f = o.footer(all); if (f) tfoot.appendChild(f); }
    if (srv) info.textContent = loading ? 'Loading...' : total ? `Showing ${(page - 1) * size + 1}–${(page - 1) * size + total}${hasMore ? ' - more on the next page' : ''}` : '0 records';
    else info.textContent = total ? `Showing ${(page - 1) * size + 1}–${Math.min(total, page * size)} of ${total}${total !== rows.length ? ` (filtered from ${rows.length})` : ''}` : '0 records';
    clear(pager);
    const sizeSel = selectBox({ options: [10, 25, 50, 100, 250].map((n) => ({ value: n, label: `${n} / page` })), value: size, clearable: false, searchable: false, small: true, onChange: (v) => { size = v; page = 1; srv ? reload() : draw(); } });
    sizeSel.style.width = '120px';
    pager.append(sizeSel,
      h('button', { class: 'btn sm icon', disabled: page <= 1 || loading, onClick: () => { page--; srv ? reload() : draw(); }, title: 'Previous' }, icon('chevLeft')),
      h('span', null, srv ? `Page ${page}` : `Page ${page} / ${pages}`),
      h('button', { class: 'btn sm icon', disabled: srv ? (!hasMore || loading) : page >= pages, onClick: () => { page++; srv ? reload() : draw(); }, title: 'Next' }, icon('chevRight')));
    const sa = thead.querySelector('#sel-all'); if (sa) { sa.checked = slice.length > 0 && slice.every((r) => sel.has(r[o.rowKey])); }
  }
  let refreshAll = true;

  async function exportCSV() {
    const ex = cols.filter((c) => c.exportable !== false && c.label);
    if (srv) {   // download every record that matches the current search / filters / dates (up to 20,000)
      const CAP = 20000; const STEP = 500; const all = []; toast('Preparing the download...', 'ok');
      try {
        for (let from = 0; from < CAP; from += STEP) {
          const part = await srv.fetch({ from, to: from + STEP - 1, q, sort: serverSort(), filters: { ...fvals }, forExport: true });
          all.push(...part); if (part.length < STEP) break;
        }
      } catch (e) { toast(e.message || 'Download failed', 'err'); return; }
      const data = [ex.map((c) => c.label), ...all.map((r) => ex.map((c) => { const v = c.exportValue ? c.exportValue(r) : val(c, r); return v instanceof Date ? v.toISOString() : v; }))];
      downloadFile(`${o.exportName || 'export'}-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(data));
      if (all.length >= CAP) toast('Only the first 20,000 records were downloaded - narrow the dates to get the rest.', 'warn');
      return;
    }
    const data = [ex.map((c) => c.label), ...view().map((r) => ex.map((c) => { const v = c.exportValue ? c.exportValue(r) : val(c, r); return v instanceof Date ? v.toISOString() : v; }))];
    downloadFile(`${o.exportName || 'export'}-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(data));
  }

  const serverSort = () => { if (!sort) return null; const c = cols.find((x) => x.key === sort.key); return { ...sort, sk: c && c.sk ? c.sk : null }; };
  async function reload() {
    if (!srv) return draw();
    const my = ++seq; loading = true; loadErr = null; draw();
    try {
      const from = (page - 1) * size;
      const got = await srv.fetch({ from, to: from + size, q, sort: serverSort(), filters: { ...fvals } });   // one extra row tells us if a next page exists
      if (my !== seq) return;
      hasMore = got.length > size; rows = hasMore ? got.slice(0, size) : got;
      if (!rows.length && page > 1) { page = 1; loading = false; return reload(); }
    } catch (e) { if (my !== seq) return; loadErr = e.message || 'Unknown error'; rows = []; hasMore = false; }
    loading = false; refreshFilterOptions(); draw();
  }

  refreshFilterOptions(); draw();
  return {
    el, reload, reset() { page = 1; return reload(); },
    setRows(r) { rows = r || []; refreshFilterOptions(); draw(); },
    getRows: () => rows, getView: view,
    selected: () => [...sel], clearSelection() { sel.clear(); draw(); o.onSelect && o.onSelect([]); },
    refresh: draw,
    setFilter(k, v) { fvals[k] = v; const sb = filterEls.find((s) => s._f.key === k); sb && sb.setValue(v, true); page = 1; draw(); },
    setSearch(s) { q = s; search.querySelector('input').value = s; draw(); },
  };
}

/** Click-to-sort for plain tables (dashboard cards etc.). Call once on a container; works for tables rebuilt later. Total rows stay at the bottom. */
export function enableTableSort(container) {
  container.classList.add('sortable-tables');
  container.addEventListener('click', (ev) => {
    const th = ev.target.closest('th'); if (!th) return;
    const table = th.closest('table.dt'); if (!table || table.querySelector('th.sortable') || !container.contains(table)) return;
    const tbody = table.tBodies[0]; if (!tbody) return;
    const idx = [...th.parentNode.children].indexOf(th);
    const rows = [...tbody.rows]; rows.forEach((r, i) => { if (r.dataset.o === undefined) r.dataset.o = i; });
    const isTotal = (r) => /^\s*total/i.test(r.cells[0]?.textContent || '');
    const body = rows.filter((r) => !isTotal(r)); const totals = rows.filter(isTotal);
    const dir = th.dataset.sd === 'asc' ? 'desc' : th.dataset.sd === 'desc' ? 'none' : 'asc';
    table.querySelectorAll('th').forEach((x) => { delete x.dataset.sd; x.classList.remove('sorted'); });
    if (dir !== 'none') { th.dataset.sd = dir; th.classList.add('sorted'); }
    const num = (t) => { const x = t.replace(/[₹,%\s]/g, '').replace(/,/g, ''); if (x === '' || x === '—' || x === '-') return null; const n = Number(x); return Number.isFinite(n) ? n : null; };
    const key = (r) => { const t = (r.cells[idx]?.textContent || '').trim(); const n = num(t); return n === null ? t.toLowerCase() : n; };
    body.sort((a, b) => { if (dir === 'none') return a.dataset.o - b.dataset.o; const x = key(a); const y = key(b); const d = dir === 'asc' ? 1 : -1;
      if (typeof x === 'number' && typeof y === 'number') return d * (x - y); if (typeof x === 'number') return -1; if (typeof y === 'number') return 1; return d * String(x).localeCompare(String(y), undefined, { numeric: true }); });
    [...body, ...totals].forEach((r) => tbody.appendChild(r));
  });
}
