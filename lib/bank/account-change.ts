/**
 * Ochrona przed podmianą rachunku dostawcy („zmieniliśmy numer konta”): rachunek z faktury porównany z rachunkami,
 * na które firma już płaciła temu dostawcy (przelewy z wyciągów połączone z jego fakturami).
 * Nowy rachunek u znanego dostawcy = ostrzeżenie przed paczką przelewów; dostawca bez historii – bez ostrzeżenia.
 */
import { chunks, fetchAll } from '@/lib/supabase/fetch-all'
import type { createServiceRoleClient } from '@/lib/supabase/server'

const digits = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '')

/** Rachunek jako same cyfry („PL61 1090…” i „61109…” to ten sam rachunek). */
export const normAccount = (s: string | null | undefined) => digits(s)

export interface AccountCheck {
  status: 'known' | 'new' | 'no_history'
  /** Rachunki, na które płaciliśmy wcześniej (gdy status 'new') */
  previous: string[]
}

export function checkSupplierAccount(account: string | null | undefined, paidBefore: readonly string[]): AccountCheck {
  const acc = normAccount(account)
  const prev = [...new Set(paidBefore.map(normAccount).filter(a => a.length >= 10))]
  if (!acc || !prev.length) return { status: 'no_history', previous: [] }
  return prev.includes(acc) ? { status: 'known', previous: [] } : { status: 'new', previous: prev.slice(0, 3) }
}

/** Zapis rachunku do ostrzeżenia: „…1234 5678” (ostatnie 8 cyfr). */
export const accountTail = (s: string) => {
  const d = normAccount(s)
  return d.length > 8 ? `…${d.slice(-8, -4)} ${d.slice(-4)}` : d
}

type Sb = ReturnType<typeof createServiceRoleClient>

/**
 * Rachunki, na które firma płaciła wskazanym dostawcom: faktury KSeF dostawcy → płatności połączone z wyciągiem →
 * rachunek kontrahenta w transakcji bankowej. Wynik: NIP → lista rachunków (cyfry). Błąd = null:
 * płatność nie jest blokowana, ale ekran mówi, że rachunku nie sprawdzono (SEC-33).
 */
export async function loadPaidAccounts(
  sb: Sb,
  companyId: string,
  nips: readonly string[],
): Promise<Record<string, string[]> | null> {
  const out: Record<string, string[]> = {}
  if (!nips.length) return out
  try {
    const invoices: { id: string; seller_nip: string }[] = []
    for (const part of chunks([...new Set(nips)], 100))
      invoices.push(
        ...(await fetchAll<{ id: string; seller_nip: string }>((f, t) =>
          sb
            .from('ksef_imported_invoices')
            .select('id, seller_nip')
            .eq('company_id', companyId)
            .in('seller_nip', part)
            .order('id')
            .range(f, t),
        )),
      )
    if (!invoices.length) return out
    const nipOf = new Map(invoices.map(i => [i.id, i.seller_nip]))
    const pays: { ksef_invoice_id: string; bank_transaction_id: string }[] = []
    for (const part of chunks([...nipOf.keys()], 150))
      pays.push(
        ...(await fetchAll<{ ksef_invoice_id: string; bank_transaction_id: string }>((f, t) =>
          sb
            .from('purchase_invoice_payments')
            .select('id, ksef_invoice_id, bank_transaction_id')
            .eq('company_id', companyId)
            .in('ksef_invoice_id', part)
            .not('bank_transaction_id', 'is', null)
            .order('id')
            .range(f, t),
        )),
      )
    if (!pays.length) return out
    const accOf = new Map<string, string>()
    for (const part of chunks([...new Set(pays.map(p => p.bank_transaction_id))], 150)) {
      const rows = await fetchAll<{ id: string; counterparty_account: string | null }>((f, t) =>
        sb
          .from('bank_transactions')
          .select('id, counterparty_account')
          .eq('company_id', companyId)
          .in('id', part)
          .order('id')
          .range(f, t),
      )
      for (const r of rows) if (r.counterparty_account) accOf.set(r.id, normAccount(r.counterparty_account))
    }
    for (const p of pays) {
      const nip = nipOf.get(p.ksef_invoice_id)
      const acc = accOf.get(p.bank_transaction_id)
      if (!nip || !acc) continue
      const list = (out[nip] ??= [])
      if (!list.includes(acc)) list.push(acc)
    }
  } catch (e) {
    console.error('[account-change] odczyt historii rachunków:', (e as Error).message)
    return null
  }
  return out
}
