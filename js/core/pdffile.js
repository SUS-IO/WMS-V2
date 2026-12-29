// One PDF per master record / challan, kept in the private attachments bucket.
import { sb } from './api.js';
import { h, btn, act, badge } from './ui.js';
import { compressPdf, maxPdfBytes, fmtSize } from './compress.js';

export const BUCKET = 'job-attachments';
const MASTER = '00000000-0000-0000-0000-000000000000/master';   // admin-only folder

export async function openPdf(path) {
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) throw new Error('Could not open the PDF');
  window.open(data.signedUrl, '_blank', 'noopener');
}

export async function uploadPdf(file, folder) {
  if (file.type !== 'application/pdf') throw new Error('Only a PDF file is allowed');
  const { blob } = await compressPdf(file);
  if (blob.size > maxPdfBytes()) throw new Error(`The PDF is ${fmtSize(blob.size)} - larger than the ${fmtSize(maxPdfBytes())} limit. Scan at a lower resolution (150 dpi).`);
  const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.pdf`;
  const up = await sb.storage.from(BUCKET).upload(path, blob, { contentType: 'application/pdf' });
  if (up.error) throw new Error(up.error.message);
  return path;
}

// PDF field of a master form (vehicle / asset). save() returns the columns to store.
export function masterPdf(rec) {
  let file = null;
  const info = h('span', { class: 'small muted' }, rec.pdf_name || 'No file');
  const input = h('input', { type: 'file', accept: 'application/pdf', style: { display: 'none' } });
  input.onchange = () => { file = input.files[0] || null; if (file) info.textContent = file.name; };
  const el = h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } },
    btn(rec.pdf_path ? 'Replace PDF' : 'Choose PDF', { cls: 'sm', icon: 'upload', onClick: () => input.click() }),
    rec.pdf_path ? btn('Open', { cls: 'sm ghost', icon: 'file', onClick: act(() => openPdf(rec.pdf_path)) }) : null,
    info, input);
  async function save() {
    if (!file) return {};
    const path = await uploadPdf(file, MASTER);
    return { pdf_path: path, pdf_name: file.name };
  }
  // call after the record is saved: the replaced file is no longer needed
  const cleanup = async () => { if (file && rec.pdf_path) await sb.storage.from(BUCKET).remove([rec.pdf_path]).catch(() => {}); };
  return { el, save, cleanup };
}
