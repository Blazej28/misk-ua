import { createServiceRoleClient } from '@/lib/supabase/server'
import { numberSearchPart, sameInvoice } from './invoice-match-core'

/**
 * Faktury ze zdjęć (WhatsApp, „Moje dokumenty”) a faktury w aplikacji i w KSeF.
 *
 * - Sprzedaż: zdjęcie faktury wystawionej poza aplikacją → szkic w Fakturach; gdy ta sama faktura jest już
 *   wystawiona w aplikacji albo pobrana z KSeF, dokument tylko się z nią wiąże.
 * - Zakupy: gdy ta sama faktura przyjdzie z KSeF, wersja z KSeF jest ważniejsza (oryginał). Dokument ze zdjęciem
 *   zostaje w „Moje dokumenty” jako historia (z plikiem), powiązany z fakturą z KSeF i nie liczy się drugi raz.
 * - Dubel (to samo zdjęcie wysłane ponownie): oznaczony duplicate_of, nie liczy się drugi raz.
 */

// 'invoice' – „Faktura” dodana w Moich dokumentach (bez rozróżnienia sprzedaż / koszt)
export const INVOICE_DOC_TYPES = ['sales_invoice', 'cost_invoice', 'invoice'] as const

export interface InvoiceDoc {
  id: string
  company_id: string
  document_type: string | null
  ai_invoice_number: string | null
  ai_contractor_nip: string | null
  amount: number | string | null
  created_at?: string
}

export interface InvoiceMatch {
  ksef?: { id: string; number: string; ksefNumber: string; sale: boolean }
  sales?: { id: string; number: string | null; status: string }
}

const like = (part: string) => `%${part.replace(/[%_]/g, '')}%`

/** Ta sama faktura w KSeF (sprzedaż albo zakup – zdjęcie bywa źle rozpoznane) i w fakturach sprzedaży aplikacji. */
export async function findInvoiceMatch(doc: InvoiceDoc): Promise<InvoiceMatch> {
  const part = numberSearchPart(doc.ai_invoice_number)
  if (!part) return {}
  const supabase = createServiceRoleClient()
  const key = { number: doc.ai_invoice_number, nip: doc.ai_contractor_nip, gross: doc.amount }
  const [ksef, sales] = await Promise.all([
    supabase
      .from('ksef_imported_invoices')
      .select('id, invoice_number, ksef_number, subject_type, seller_nip, buyer_nip, gross_amount')
      .eq('company_id', doc.company_id)
      // podmiot inny / upoważniony to nie koszt firmy: zdjęcie nie może się z nim powiązać (zniknęłoby z KPiR)
      .in('subject_type', ['Subject1', 'Subject2'])
      .ilike('invoice_number', like(part))
      .limit(50),
    supabase
      .from('sales_invoices')
      .select('id, number, status, buyer_nip, gross_total')
      .eq('company_id', doc.company_id)
      .neq('status', 'cancelled')
      .ilike('number', like(part))
      .limit(50),
  ])
  const out: InvoiceMatch = {}
  const k = (ksef.data ?? []).find(r =>
    sameInvoice(key, {
      number: r.invoice_number,
      nip: r.subject_type === 'Subject1' ? r.buyer_nip : r.seller_nip,
      gross: r.gross_amount,
    }),
  )
  if (k)
    out.ksef = { id: k.id, number: k.invoice_number, ksefNumber: k.ksef_number, sale: k.subject_type === 'Subject1' }
  const s = (sales.data ?? []).find(r => sameInvoice(key, { number: r.number, nip: r.buyer_nip, gross: r.gross_total }))
  if (s) out.sales = { id: s.id, number: s.number, status: s.status }
  return out
}

/** Wcześniej zapisany dokument z tą samą fakturą (dubel). */
export async function findDuplicateDoc(doc: InvoiceDoc): Promise<{ id: string; created_at: string } | null> {
  const part = numberSearchPart(doc.ai_invoice_number)
  if (!part) return null
  const { data } = await createServiceRoleClient()
    .from('documents')
    .select('id, ai_invoice_number, ai_contractor_nip, amount, created_at')
    .eq('company_id', doc.company_id)
    .in('document_type', [...INVOICE_DOC_TYPES])
    .is('duplicate_of', null)
    .neq('id', doc.id)
    .ilike('ai_invoice_number', like(part))
    .order('created_at', { ascending: true })
    .limit(20)
  const before = (data ?? []).filter(d => !doc.created_at || d.created_at <= doc.created_at)
  const hit = before.find(d =>
    sameInvoice(
      { number: doc.ai_invoice_number, nip: doc.ai_contractor_nip, gross: doc.amount },
      { number: d.ai_invoice_number, nip: d.ai_contractor_nip, gross: d.amount },
    ),
  )
  return hit ? { id: hit.id, created_at: hit.created_at } : null
}

/** Zapisuje powiązanie dokumentu; poprawia też rodzaj, gdy KSeF mówi inaczej niż odczyt zdjęcia (np. sprzedaż wzięta za koszt). */
export async function applyInvoiceMatch(doc: InvoiceDoc, m: InvoiceMatch): Promise<boolean> {
  if (!m.ksef && !m.sales) return false
  const patch: Record<string, unknown> = {}
  if (m.ksef) {
    patch.ksef_invoice_id = m.ksef.id
    patch.document_type = m.ksef.sale ? 'sales_invoice' : 'cost_invoice'
  } else if (m.sales) patch.document_type = 'sales_invoice'
  if (m.sales) patch.sales_invoice_id = m.sales.id
  if (m.ksef || m.sales?.status === 'issued') patch.superseded_at = new Date().toISOString()
  const { error } = await createServiceRoleClient().from('documents').update(patch).eq('id', doc.id)
  if (error) console.error('[invoice-match] zapis powiązania:', error.message)
  return !error
}

/**
 * Przegląd dokumentów-faktur firmy (po pobraniu z KSeF, po wystawieniu): dublom ustawia duplicate_of,
 * a zgodnym z KSeF / aplikacją – powiązanie. Zwraca liczby zmian.
 */
export async function linkInvoiceDocuments(companyId: string): Promise<{ linked: number; duplicates: number }> {
  const supabase = createServiceRoleClient()
  const since = new Date(Date.now() - 400 * 86_400_000).toISOString()
  const { data, error } = await supabase
    .from('documents')
    .select(
      'id, company_id, document_type, ai_invoice_number, ai_contractor_nip, amount, created_at, sales_invoice_id, superseded_at',
    )
    .eq('company_id', companyId)
    .in('document_type', [...INVOICE_DOC_TYPES])
    .is('duplicate_of', null)
    .is('ksef_invoice_id', null)
    .not('ai_invoice_number', 'is', null)
    .gte('created_at', since)
    .order('created_at', { ascending: true })
    .limit(500)
  if (error) {
    // Baza bez migracji 095
    console.error('[invoice-match] przegląd:', error.message)
    return { linked: 0, duplicates: 0 }
  }
  let linked = 0
  let duplicates = 0
  for (const d of data ?? []) {
    const dup = await findDuplicateDoc(d)
    if (dup) {
      const { error: e } = await supabase.from('documents').update({ duplicate_of: dup.id }).eq('id', d.id)
      if (!e) duplicates++
      continue
    }
    const m = await findInvoiceMatch(d)
    // Szkic utworzony ze zdjęcia jest już powiązany – czekamy na KSeF albo wystawienie
    if (
      !m.ksef &&
      (!m.sales || (m.sales.id === d.sales_invoice_id && (m.sales.status !== 'issued' || d.superseded_at)))
    )
      continue
    if (await applyInvoiceMatch(d, m)) linked++
  }
  return { linked, duplicates }
}
