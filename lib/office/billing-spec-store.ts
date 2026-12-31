import { createHash } from 'node:crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { specFingerprint, type BillingSpec, type PriceMode, type SpecItem } from './billing-spec-core'

/** Zapis specyfikacji faktur biura i wersji cennika (migracja 490). Historii nie zmieniamy, tylko dopisujemy. */

export const specHash = (spec: BillingSpec) => createHash('sha256').update(specFingerprint(spec)).digest('hex')

/** Porównanie niezależne od kolejności pól (jsonb zapisuje je we własnej). */
const canon = (v: unknown): string =>
  JSON.stringify(v, (_k, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)))
      : x,
  )

export interface PriceVersionRow {
  version: number
  price_mode: PriceMode
  items: SpecItem[]
  created_at: string
}

export async function priceVersions(recurringId: string): Promise<PriceVersionRow[]> {
  const { data, error } = await createServiceRoleClient()
    .from('office_price_versions')
    .select('version, price_mode, items, created_at')
    .eq('recurring_id', recurringId)
    .order('version', { ascending: false })
    .limit(200)
  if (error) throw new Error(`Wersje cennika: ${error.message}`)
  return (data ?? []) as PriceVersionRow[]
}

/** Numer wersji cennika, z której liczymy. Harmonogram wczytany przed chwilą mógł się już zmienić, więc szukamy po treści. */
export async function currentPriceVersion(
  recurringId: string,
  mode: PriceMode,
  items: SpecItem[],
): Promise<{ version: number | null; since: string | null }> {
  const key = canon(items)
  const hit = (await priceVersions(recurringId)).find(v => v.price_mode === mode && canon(v.items) === key)
  return { version: hit?.version ?? null, since: hit?.created_at ?? null }
}

/** Zwraca treść błędu albo null. */
export async function saveInvoiceSpec(
  s: { id: string; company_id: string; buyer_company_id?: string | null },
  invoiceId: string,
  spec: BillingSpec,
  userId: string | null,
): Promise<string | null> {
  const { error } = await createServiceRoleClient()
    .from('office_invoice_specs')
    .insert({
      recurring_id: s.id,
      run_date: spec.run_date,
      company_id: s.company_id,
      client_id: s.buyer_company_id,
      months: spec.months,
      invoice_id: invoiceId,
      hash: specHash(spec),
      net: spec.totals.net,
      vat: spec.totals.vat,
      gross: spec.totals.gross,
      snapshot: spec,
      created_by: userId,
    })
  return error ? `Nie zapisano specyfikacji faktury: ${error.message}` : null
}
