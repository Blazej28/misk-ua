import { createServiceRoleClient } from '@/lib/supabase/server'
import { offerNumber } from './offers'

/** Adres aplikacji do linków (WhatsApp, MiSKA). */
export const appBaseUrl = () => (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')

/**
 * Zapis nowej oferty z kolejnym numerem OF/n/rok. Przy równoczesnym zapisie unikalny indeks
 * odrzuca dubel numeru, wtedy próbujemy z następnym.
 */
export async function insertOffer(
  companyId: string,
  userId: string,
  fields: Record<string, unknown>,
): Promise<{ id: string; number: string } | { error: string; missingTable?: boolean }> {
  const supabase = createServiceRoleClient()
  const issueDate = typeof fields.issue_date === 'string' ? fields.issue_date : new Date().toISOString().slice(0, 10)
  const year = Number(issueDate.slice(0, 4))
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: last } = await supabase
      .from('sales_offers')
      .select('number_seq')
      .eq('company_id', companyId)
      .eq('number_year', year)
      .order('number_seq', { ascending: false })
      .limit(1)
      .maybeSingle()
    const seq = ((last?.number_seq as number | undefined) ?? 0) + 1
    const { data, error } = await supabase
      .from('sales_offers')
      .insert({ ...fields, issue_date: issueDate, company_id: companyId, number_seq: seq, number_year: year, number: offerNumber(seq, year), created_by: userId })
      .select('id, number')
      .single()
    if (!error) return { id: data.id as string, number: data.number as string }
    if (!/duplicate key|uq_sales_offers_number/i.test(error.message)) {
      return { error: error.message, missingTable: /sales_offers/.test(error.message) && /does not exist|schema cache|Could not find/i.test(error.message) }
    }
  }
  return { error: 'Nie udało się nadać numeru oferty, spróbuj ponownie' }
}
