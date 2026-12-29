// Work type of a spare (admin-managed dropdown "work_type"; mandatory or not = setting work_type_mandatory)
import { rpc, dropdown, setting, isWs, myWorkshopId, wsModule } from './api.js';
import { h, act, toast } from './ui.js';
import { selectBox } from './select.js';

export const workTypes = () => dropdown('work_type');
// BOV and RC Bin have their own "work type mandatory" switch
export const wtMandatory = () => { const m = isWs() ? wsModule(myWorkshopId()) : 'workshop'; const v = setting(m === 'workshop' ? 'work_type_mandatory' : `${m}_work_type_mandatory`, false); return v === true || v === 'true'; };

// field for the "add spare" dialogs
export function wtPicker() {
  const opts = workTypes().map((v) => ({ value: v, label: v }));
  return selectBox({ options: opts, placeholder: opts.length ? 'Select work type' : 'No work types set up (admin)', clearable: true });
}
export const wtHint = () => (wtMandatory() ? 'Required for every spare.' : 'Optional.');
export function wtCheck(sel) { if (wtMandatory() && workTypes().length && !sel.getValue()) throw new Error('Select the Work type'); }
export async function wtSave(kind, id, sel) { const v = sel?.getValue(); if (id && v) await rpc('set_spare_work_type', { p_kind: kind, p_id: id, p_work_type: v }); }

// inline editor in the spares table (kind = 'job_card' | 'consumable')
export function wtCell(kind, row, editable, reload) {
  const cur = row.work_type || '';
  if (!editable) return cur ? h('span', null, cur) : h('span', { class: 'muted' }, '-');
  const list = workTypes(); if (cur && !list.includes(cur)) list.push(cur);
  const sel = h('select', { class: 'inp', style: { minWidth: '130px', ...(wtMandatory() && !cur ? { borderColor: 'var(--danger, #d33)' } : {}) } },
    h('option', { value: '' }, wtMandatory() ? 'Select *' : '- none -'), ...list.map((v) => h('option', { value: v, selected: v === cur || null }, v)));
  sel.addEventListener('change', act(async () => { await rpc('set_spare_work_type', { p_kind: kind, p_id: row.id, p_work_type: sel.value }); toast('Work type saved'); await reload?.(); }));
  return sel;
}
