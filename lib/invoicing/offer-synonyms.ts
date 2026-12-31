import { createServiceRoleClient } from '@/lib/supabase/server'
import { normalizePhrase, type Synonym } from './offer-match'
import { safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

export const synonymsMissing = (m: string) =>
  /offer_item_synonyms/.test(m) && /does not exist|schema cache|Could not find/i.test(m)

/** Zapamiętane sformułowania firmy (najnowsze najpierw). Brak tabeli = pusta lista. */
export async function loadSynonyms(companyId: string): Promise<Synonym[]> {
  const supabase = createServiceRoleClient()
  const { data, error } = await allRows(
    supabase
      .from('offer_item_synonyms')
      .select('product_id, phrase')
      .eq('company_id', companyId)
      .order('last_used_at', { ascending: true }),
  )
  if (error) return []
  return (data ?? []) as Synonym[]
}

/**
 * Zapisuje zaakceptowane dopasowanie: sformułowanie z zapytania → pozycja cennika.
 * To samo sformułowanie przypisane do innej pozycji przenosi się na nową (ostatnia decyzja wygrywa).
 */
export async function saveSynonym(
  companyId: string,
  productId: string,
  phrase: string,
  userId: string,
): Promise<{ ok: true; same: boolean } | { error: string; missing?: boolean }> {
  const norm = normalizePhrase(phrase)
  if (!norm) return { error: 'Puste sformułowanie' }
  const supabase = createServiceRoleClient()
  const { data: product } = await supabase
    .from('invoice_products')
    .select('id, name')
    .eq('id', productId)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!product) return { error: 'Nie znaleziono pozycji cennika' }
  // Sformułowanie identyczne z nazwą pozycji niczego nie uczy
  if (normalizePhrase(product.name as string) === norm) return { ok: true, same: true }
  const now = new Date().toISOString()
  const { data: existing, error: e1 } = await supabase
    .from('offer_item_synonyms')
    .select('id, product_id, uses')
    .eq('company_id', companyId)
    .eq('phrase_norm', norm)
    .maybeSingle()
  if (e1) return { error: safeErrorText(e1.message), missing: synonymsMissing(e1.message) }
  const { error } = existing
    ? await supabase
        .from('offer_item_synonyms')
        .update({
          product_id: productId,
          phrase: phrase.trim().slice(0, 1000),
          uses: existing.product_id === productId ? Number(existing.uses) + 1 : 1,
          last_used_at: now,
        })
        .eq('id', existing.id)
    : await supabase.from('offer_item_synonyms').insert({
        company_id: companyId,
        product_id: productId,
        phrase: phrase.trim().slice(0, 1000),
        phrase_norm: norm,
        created_by: userId,
        last_used_at: now,
      })
  if (error) return { error: safeErrorText(error.message), missing: synonymsMissing(error.message) }
  return { ok: true, same: false }
}
