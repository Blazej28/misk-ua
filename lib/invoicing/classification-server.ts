import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { classificationFingerprint, classifyTransaction, transactionLabel } from './foreign-trade'
import { FT_HOME_CURRENCY, FT_UI } from './foreign-trade-country'
import { classificationInput, type InvoiceInput, type ItemInput } from './invoice-service'
import { withCompany } from '@/lib/company-link'

/**
 * Serwerowa część klasyfikacji sprzedaży zagranicznej:
 *  - rodzaj pozycji (towar / usługa) z cennika,
 *  - korekta faktury walutowej dostaje walutę i kurs faktury pierwotnej (nie z formularza),
 *  - potwierdzenie klasyfikacji: tylko osoba z uprawnieniem „finance” (Księgowa, Właściciel, Administrator) albo superadmin,
 *  - prośba o potwierdzenie: powiadomienie w aplikacji firmy.
 */

/** Czy zalogowana osoba może potwierdzać klasyfikację transakcji w tej firmie. */
export async function canConfirmClassification(companyId: string): Promise<boolean> {
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  return !g.error
}

/** Dopisuje do pozycji rodzaj z cennika (invoice_products.kind: product / service). */
export async function withSupplyKinds(items: ItemInput[]): Promise<ItemInput[]> {
  const ids = [...new Set(items.map(i => i.product_id).filter((x): x is string => typeof x === 'string' && !!x))]
  if (!ids.length) return items
  const { data } = await createServiceRoleClient().from('invoice_products').select('id, kind').in('id', ids)
  const kinds = new Map((data ?? []).map(p => [p.id as string, p.kind as string]))
  return items.map(i => {
    const k = i.product_id ? kinds.get(i.product_id) : undefined
    return k === 'product' || k === 'service' ? { ...i, supply_kind: k } : i
  })
}

export interface PreparedInput {
  input: InvoiceInput
  /** Pola potwierdzenia do zapisania przy fakturze (gdy potwierdzono teraz) */
  confirmPatch: Record<string, unknown> | null
}

/**
 * Przygotowuje dane faktury przed buildInvoice: rodzaj pozycji, kurs korekty, potwierdzenie klasyfikacji.
 * `stored` = faktura z bazy (przy edycji), `confirm` = prośba o potwierdzenie z formularza.
 */
export async function prepareInvoiceInput(
  input: InvoiceInput,
  opts: { stored?: Record<string, unknown> | null; userId: string; confirm?: boolean },
): Promise<PreparedInput> {
  const out: InvoiceInput = { ...input, items: await withSupplyKinds(input.items ?? []) }
  const supabase = createServiceRoleClient()

  // Korekta faktury walutowej: waluta i kurs z faktury pierwotnej (art. 31a ust. 2a ustawy o VAT;
  // SK: kurz pôvodnej faktúry; UA: курс первинної події)
  const correctedId = (opts.stored?.corrected_invoice_id as string | null | undefined) ?? input.corrected_invoice_id
  if ((out.kind === 'KOR' || opts.stored?.kind === 'KOR') && correctedId) {
    const { data: orig } = await supabase
      .from('sales_invoices')
      .select('company_id, currency, exchange_rate, exchange_rate_date, exchange_rate_table, exchange_rate_source, transaction_type')
      .eq('id', correctedId)
      .maybeSingle()
    if (orig && orig.company_id === input.company_id) {
      out.currency = orig.currency ?? FT_HOME_CURRENCY
      if ((orig.currency ?? FT_HOME_CURRENCY) !== FT_HOME_CURRENCY) {
        out.exchange_rate = orig.exchange_rate
        out.exchange_rate_date = orig.exchange_rate_date
        out.exchange_rate_table = orig.exchange_rate_table
        out.exchange_rate_source = (orig.exchange_rate_source as string | null) ?? 'original'
      }
      if (!out.transaction_type && orig.transaction_type) out.transaction_type = orig.transaction_type as string
    }
  }

  // Potwierdzenie klasyfikacji: nowe (uprawniona osoba zaznaczyła) albo zapisane wcześniej
  let confirmPatch: Record<string, unknown> | null = null
  if (opts.confirm && (await canConfirmClassification(input.company_id))) {
    const now = new Date().toISOString()
    confirmPatch = {
      classification_confirmed_at: now,
      classification_confirmed_by: opts.userId,
      classification_fingerprint: classificationFingerprint(classificationInput(out)),
    }
    out.classification_confirmed_at = now
    out.classification_fingerprint = confirmPatch.classification_fingerprint as string
  } else {
    out.classification_confirmed_at = (opts.stored?.classification_confirmed_at as string | null | undefined) ?? null
    out.classification_fingerprint = (opts.stored?.classification_fingerprint as string | null | undefined) ?? null
  }
  return { input: out, confirmPatch }
}

/** Prośba o potwierdzenie klasyfikacji: powiadomienie (dzwonek właściciela i księgowej) + znacznik na fakturze. */
export async function requestClassificationConfirm(invoiceId: string, input: InvoiceInput, requestedBy: string | null) {
  const supabase = createServiceRoleClient()
  const cls = classifyTransaction(classificationInput(input))
  const type = cls.type ? transactionLabel(cls.type) : FT_UI.notifyNoType
  const link = withCompany(`/invoices/sales/${invoiceId}/edit`, input.company_id)
  await supabase.from('sales_invoices').update({ classification_requested_at: new Date().toISOString() }).eq('id', invoiceId)
  const { error } = await supabase.from('client_notifications').insert({
    company_id: input.company_id,
    title: FT_UI.notifyTitle(input.buyer_name ?? null).slice(0, 200),
    body: [FT_UI.notifyType(type), ...cls.reasons, FT_UI.notifyOpen].join('\n'),
    type: 'invoice_classification',
    status: 'unread',
    metadata: { kind: 'invoice_classification', invoice_id: invoiceId, requested_by: requestedBy, link },
  })
  if (error) console.error('[classification] powiadomienie:', error.message)
}
