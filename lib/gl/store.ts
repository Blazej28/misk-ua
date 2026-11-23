import { createServiceRoleClient } from '@/lib/supabase/server'
import type { GlEntryInput } from './auto'

/** Zapis dowodów pełnej księgowości (wspólny dla API dziennika i zamknięcia roku). */

export async function ensureYearOpen(companyId: string, year: number) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('gl_fiscal_years').select('status').eq('company_id', companyId).eq('year', year).maybeSingle()
  if (data?.status === 'closed') return `Rok ${year} jest zamknięty`
  if (!data) await supabase.from('gl_fiscal_years').insert({ company_id: companyId, year, start_date: `${year}-01-01`, end_date: `${year}-12-31` })
  return null
}

export async function insertEntry(companyId: string, e: GlEntryInput, userId: string) {
  const supabase = createServiceRoleClient()
  const year = Number(e.booking_date.slice(0, 4))
  const { data, error } = await supabase
    .from('gl_entries')
    .insert({
      company_id: companyId,
      year,
      journal: e.journal,
      doc_number: e.doc_number.slice(0, 200),
      doc_date: e.doc_date,
      operation_date: e.operation_date || null,
      booking_date: e.booking_date,
      description: e.description.slice(0, 500),
      counterparty_nip: e.counterparty_nip || null,
      counterparty_name: e.counterparty_name || null,
      source_key: e.source_key || null,
      status: 'buffer',
      created_by: userId,
    })
    .select('id')
    .single()
  if (error) return { error }
  const { error: le } = await supabase.from('gl_lines').insert(
    e.lines.map(l => ({
      company_id: companyId,
      entry_id: data.id,
      account_number: l.account_number,
      side: l.side,
      amount: Math.round(l.amount * 100) / 100,
      description: l.description || null,
      counterparty_nip: l.counterparty_nip || null,
      counterparty_name: l.counterparty_name || null,
      settlement_doc: l.settlement_doc || null,
      due_date: l.due_date || null,
    })),
  )
  if (le) {
    await supabase.from('gl_entries').delete().eq('id', data.id)
    return { error: le }
  }
  return { id: data.id as string }
}
