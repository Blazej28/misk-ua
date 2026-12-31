import { createServiceRoleClient } from '@/lib/supabase/server'
import { WZ_T } from './wz-texts'
import { safeErrorText } from '@/lib/security/safe-error'

export interface LineInput {
  name?: unknown
  quantity?: unknown
  unit?: unknown
  project_id?: unknown
  unit_price?: unknown
  net_amount?: unknown
}

const s = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const num = (v: unknown) => {
  if (v == null || v === '') return null
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}
const isoDate = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)

/** Pola nagłówka WZ z żądania (tylko podane klucze przy zmianie). */
export function noteFields(body: Record<string, unknown>) {
  return {
    number: s(body.number, 80) ?? '',
    issue_date: isoDate(body.issue_date),
    supplier_name: s(body.supplier_name, 300),
    supplier_nip:
      typeof body.supplier_nip === 'string' ? body.supplier_nip.replace(/[^\dA-Za-z]/g, '').slice(0, 20) || null : null,
    notes: s(body.notes, 2000),
  }
}

/** Zapisuje wszystkie pozycje WZ od nowa (numeracja 1..n); projekt musi należeć do tej samej firmy. */
export async function saveNoteLines(
  noteId: string,
  companyId: string,
  lines: LineInput[],
): Promise<{ ok: true } | { error: string }> {
  const supabase = createServiceRoleClient()
  const rows = lines
    .map(l => {
      const q = num(l.quantity)
      return {
        name: s(l.name, 500) ?? '',
        quantity: q,
        unit_price: num(l.unit_price),
        net_amount: num(l.net_amount),
        unit: s(l.unit, 20),
        project_id: s(l.project_id, 64),
      }
    })
    .filter(l => l.name)
    .slice(0, 500)
  const pids = [...new Set(rows.map(r => r.project_id).filter(Boolean))] as string[]
  if (pids.length) {
    const { data } = await supabase.from('projects').select('id').eq('company_id', companyId).in('id', pids)
    const ok = new Set((data ?? []).map(p => p.id as string))
    if (pids.some(p => !ok.has(p))) return { error: WZ_T.errProject }
  }
  const del = await supabase.from('received_delivery_note_lines').delete().eq('note_id', noteId)
  if (del.error) return { error: del.error.message }
  if (rows.length) {
    const { error } = await supabase
      .from('received_delivery_note_lines')
      .insert(rows.map((r, i) => ({ ...r, line_no: i + 1, note_id: noteId, company_id: companyId })))
    if (error) return { error: safeErrorText(error.message) }
  }
  return { ok: true }
}
