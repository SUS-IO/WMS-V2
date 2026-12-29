// "Sent back for correction" remarks shown on a job card (never printed)
import { sb, userName } from './api.js';
import { h, card, badge } from './ui.js';
import { fmtDateTime } from './format.js';

export function sendBackNotes(kind, id, status) {
  const box = h('div');
  (async () => {
    try {
      const { data, error } = await sb.from('card_send_backs').select('*').eq('card_kind', kind).eq('card_id', id).order('created_at', { ascending: false });
      if (error || !data?.length) return;
      const open = status === 'open';   // still waiting for the correction
      box.append(card({ title: open ? 'Sent back for correction by the Workshop Manager' : 'Send-back history', cls: 'mb',
        body: h('div', { class: 'col', style: { gap: '10px' } }, data.map((n, i) => h('div', { style: { borderLeft: `4px solid ${i === 0 && open ? 'var(--danger, #b91c1c)' : 'var(--border)'}`, paddingLeft: '10px', background: i === 0 && open ? 'var(--danger-bg, #fee2e2)' : 'transparent', borderRadius: '4px', padding: '6px 10px' } },
          h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } }, badge(i === 0 && open ? 'Needs correction' : 'Sent back', i === 0 && open ? 'danger' : 'muted', true), h('span', { class: 'small muted' }, `${userName(n.created_by)} · ${fmtDateTime(n.created_at)}`)),
          h('div', { style: { marginTop: '3px', whiteSpace: 'pre-wrap', fontWeight: i === 0 && open ? 600 : 400 } }, n.remarks)))) }));
    } catch { /* table not installed yet */ }
  })();
  return box;
}
