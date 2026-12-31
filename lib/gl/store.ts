import { createServiceRoleClient } from '@/lib/supabase/server'
import { glClient } from './db'
import type { GlEntryInput } from './auto'
import { round2 } from '@/lib/utils'

/** Zapis dowodów pełnej księgowości (wspólny dla API dziennika i zamknięcia roku). */

export async function ensureYearOpen(companyId: string, year: number) {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('gl_fiscal_years')
    .select('status')
    .eq('company_id', companyId)
    .eq('year', year)
    .maybeSingle()
  // Awaria odczytu to nie „rok otwarty”
  if (error) return 'Nie udało się sprawdzić, czy rok jest otwarty – spróbuj ponownie'
  if (data?.status === 'closed') return `Rok ${year} jest zamknięty`
  if (!data)
    await supabase
      .from('gl_fiscal_years')
      .insert({ company_id: companyId, year, start_date: `${year}-01-01`, end_date: `${year}-12-31` })
  return null
}

/** Wiersz gl_entries z dowodu (ten sam dla insertEntry i misk_gl_replace_entry). */
export const entryRow = (companyId: string, e: GlEntryInput & { reversal_of?: string | null }, userId: string) => ({
  company_id: companyId,
  year: Number(e.booking_date.slice(0, 4)),
  journal: e.journal,
  doc_number: e.doc_number.slice(0, 200),
  doc_date: e.doc_date,
  operation_date: e.operation_date || null,
  booking_date: e.booking_date,
  description: e.description.slice(0, 500),
  counterparty_nip: e.counterparty_nip || null,
  counterparty_name: e.counterparty_name || null,
  source_key: e.source_key || null,
  ...(e.reversal_of ? { reversal_of: e.reversal_of } : {}),
  status: 'buffer',
  created_by: userId,
})

/** Wiersze gl_lines z dowodu, bez firmy i id dowodu. */
export const lineRows = (e: GlEntryInput) =>
  e.lines.map(l => ({
    account_number: l.account_number,
    side: l.side,
    amount: round2(l.amount),
    description: l.description || null,
    counterparty_nip: l.counterparty_nip || null,
    counterparty_name: l.counterparty_name || null,
    settlement_doc: l.settlement_doc || null,
    due_date: l.due_date || null,
  }))

export async function insertEntry(
  companyId: string,
  e: GlEntryInput & { reversal_of?: string | null },
  userId: string,
  action = 'insert_entry',
) {
  const supabase = glClient(userId, action)
  const ai =
    e.ai_confidence != null
      ? { ai_confidence: Math.round(e.ai_confidence), ai_reason: e.ai_reason?.slice(0, 500) ?? null }
      : {}
  const row = entryRow(companyId, e, userId)
  let { data, error } = await supabase
    .from('gl_entries')
    .insert({ ...row, ...ai })
    .select('id')
    .single()
  // bez skryptu 189 (kolumny ai_*) zapisujemy dowód bez oceny pewności
  if (error && 'ai_confidence' in ai && /ai_confidence|ai_reason/.test(error.message ?? ''))
    ({ data, error } = await supabase.from('gl_entries').insert(row).select('id').single())
  if (error || !data) return { error: error ?? { message: 'Nie udało się zapisać dowodu' } }
  const { error: le } = await supabase
    .from('gl_lines')
    .insert(lineRows(e).map(l => ({ company_id: companyId, entry_id: data.id, ...l })))
  if (le) {
    await supabase.from('gl_entries').delete().eq('id', data.id)
    return { error: le }
  }
  return { id: data.id as string }
}
