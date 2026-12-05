import { createServiceRoleClient } from '@/lib/supabase/server'
import { docKindOf, offerNumber } from './offers'

/** Adres aplikacji do linków (WhatsApp, MiSKA). */
export const appBaseUrl = () => (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')

/**
 * Zapis nowej oferty z kolejnym numerem OF/n/rok. Przy równoczesnym zapisie unikalny indeks
 * odrzuca dubel numeru, wtedy próbujemy z następnym.
 */
let docKindColumn = false
/** Czy baza ma już kolumnę doc_kind (scripts/163). Pamiętamy tylko „tak”, żeby po migracji nie czekać na restart. */
export async function hasDocKind(): Promise<boolean> {
  if (docKindColumn) return true
  const { error } = await createServiceRoleClient().from('sales_offers').select('doc_kind').limit(1)
  docKindColumn = !error
  return docKindColumn
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Identyfikatory dokumentów źródłowych faktury (oferta albo jedna lub kilka видаткових накладних) z body żądania. */
export function sourceDocIds(v: unknown): string[] {
  const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []
  return [...new Set(list.filter((x): x is string => typeof x === 'string' && UUID.test(x.trim())).map(x => x.trim()))].slice(0, 200)
}

/**
 * Powiązanie dokumentów źródłowych z nową fakturą (zanim faktura dostanie numer i XML).
 * Oferta dostaje status „Zaakceptowana”, видаткова накладна zachowuje swój status (wydana / potwierdzona odbiorem).
 * Wiąże tylko dokumenty tej firmy, jeszcze bez faktury. Błąd nie blokuje faktury.
 */
export async function linkSourceDocs(companyId: string, invoiceId: string, ids: string[]): Promise<void> {
  if (!ids.length) return
  const supabase = createServiceRoleClient()
  const now = new Date().toISOString()
  const base = () => supabase.from('sales_offers').update({ invoice_id: invoiceId, updated_at: now }).eq('company_id', companyId).in('id', ids).is('invoice_id', null)
  if (await hasDocKind()) {
    await base().eq('doc_kind', 'delivery')
    await supabase
      .from('sales_offers')
      .update({ invoice_id: invoiceId, status: 'accepted', updated_at: now })
      .eq('company_id', companyId)
      .in('id', ids)
      .is('invoice_id', null)
      .neq('doc_kind', 'delivery')
  } else {
    await supabase.from('sales_offers').update({ invoice_id: invoiceId, status: 'accepted', updated_at: now }).eq('company_id', companyId).in('id', ids).is('invoice_id', null)
  }
}

export async function insertOffer(
  companyId: string,
  userId: string,
  fields: Record<string, unknown>,
): Promise<{ id: string; number: string } | { error: string; missingTable?: boolean }> {
  const supabase = createServiceRoleClient()
  const issueDate = typeof fields.issue_date === 'string' ? fields.issue_date : new Date().toISOString().slice(0, 10)
  const year = Number(issueDate.slice(0, 4))
  const kind = docKindOf(fields.doc_kind)
  for (let attempt = 0; attempt < 5; attempt++) {
    let lastQ = supabase.from('sales_offers').select('number_seq').eq('company_id', companyId).eq('number_year', year)
    // Bez kolumny doc_kind (przed scripts/163) są tylko oferty
    if (kind !== 'offer') lastQ = lastQ.eq('doc_kind', kind)
    else if (await hasDocKind()) lastQ = lastQ.eq('doc_kind', 'offer')
    const { data: last } = await lastQ
      .order('number_seq', { ascending: false })
      .limit(1)
      .maybeSingle()
    const seq = ((last?.number_seq as number | undefined) ?? 0) + 1
    const { data, error } = await supabase
      .from('sales_offers')
      .insert({ ...fields, issue_date: issueDate, company_id: companyId, number_seq: seq, number_year: year, number: offerNumber(seq, year, kind), ...(kind !== 'offer' ? { doc_kind: kind } : {}), created_by: userId })
      .select('id, number')
      .single()
    if (!error) return { id: data.id as string, number: data.number as string }
    if (!/duplicate key|uq_sales_offers_number/i.test(error.message)) {
      return { error: error.message, missingTable: /sales_offers/.test(error.message) && /does not exist|schema cache|Could not find/i.test(error.message) }
    }
  }
  return { error: 'Nie udało się nadać numeru oferty, spróbuj ponownie' }
}
