import { createServiceRoleClient } from '@/lib/supabase/server'
import { WORKER_DATE_FIELD } from './kinds'

const isoOrNull = (v: unknown) =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null
const textOrNull = (v: unknown, max: number) =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) || null : null

/** Pola dokumentu dodatkowego z formularza albo odczytu AI (tylko te, które przyszły). Uwagi: bez danych medycznych. */
export function extraFields(src: Record<string, unknown>) {
  const out: Record<string, string | null> = {}
  if ('title' in src) out.title = textOrNull(src.title, 160)
  if ('doc_number' in src) out.doc_number = textOrNull(src.doc_number, 80)
  if ('issued_on' in src) out.issued_on = isoOrNull(src.issued_on)
  if ('valid_until' in src) out.valid_until = isoOrNull(src.valid_until)
  if ('notes' in src) out.notes = textOrNull(src.notes, 500)
  if (out.valid_until && out.issued_on && out.valid_until < out.issued_on) out.valid_until = null
  return out
}

/**
 * Nowsza data ważności badań, karty pobytu albo zezwolenia na pracę trafia też do kartoteki osoby
 * („Orzeczenie ważne do”, „Pobyt ważny do”, „Praca ważna do”), skąd idą przypomnienia i ostrzeżenia.
 * Starszy dokument (np. dodany do historii) niczego nie nadpisuje. Zwraca nazwę zmienionego pola.
 */
export async function syncWorkerDate(doc: {
  worker_id: string
  kind: string
  valid_until: string | null
  issued_on?: string | null
}) {
  const field = WORKER_DATE_FIELD[doc.kind]
  if (!field || !doc.valid_until) return null
  const supabase = createServiceRoleClient()
  const { data: w } = await supabase
    .from('attendance_workers')
    .select(`id, ${field}`)
    .eq('id', doc.worker_id)
    .maybeSingle()
  if (!w) return null
  const current = (w as Record<string, string | null>)[field]
  if (current && current >= doc.valid_until) return null
  const patch: Record<string, unknown> = { [field]: doc.valid_until, updated_at: new Date().toISOString() }
  if (field === 'medical_exam_valid_until') {
    Object.assign(patch, {
      medical_reminder_month_sent_at: null,
      medical_reminder_2w_sent_at: null,
      medical_reminder_week_sent_at: null,
    })
    if (doc.issued_on) patch.medical_exam_date = doc.issued_on
  } else {
    Object.assign(patch, {
      legal_reminder_month_sent_at: null,
      legal_reminder_2w_sent_at: null,
      legal_reminder_week_sent_at: null,
    })
  }
  const { error } = await supabase.from('attendance_workers').update(patch).eq('id', doc.worker_id)
  if (error) {
    console.error('[hr-documents] kartoteka:', error.message)
    return null
  }
  return field
}
