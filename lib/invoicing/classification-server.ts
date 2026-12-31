import { trustedViesFields } from './vies-sign'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { classificationFingerprint, classifyTransaction, transactionLabel } from './foreign-trade'
import { FT_HOME_CURRENCY, FT_UI } from './foreign-trade-country'
import { classificationInput, type InvoiceInput, type ItemInput } from './invoice-service'
import { withCompany } from '@/lib/company-link'
import type { KsefCorrectionBase } from './ksef-correction'
import { correctionKindOf, isCorrectionKind } from './kinds'
import { advanceStates } from './advance-corrections'
import { settledAdvances, settledCorrectionError } from './advance-lock'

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
export async function withSupplyKinds(items: ItemInput[], companyId: string | null | undefined): Promise<ItemInput[]> {
  const ids = [...new Set(items.map(i => i.product_id).filter((x): x is string => typeof x === 'string' && !!x))]
  // Rodzaj tylko z cennika tej firmy (A-L5, przegląd 15.12); bez firmy – bez cennika
  if (!ids.length || !companyId) return items
  const { data } = await createServiceRoleClient()
    .from('invoice_products')
    .select('id, kind')
    .in('id', ids)
    .eq('company_id', companyId)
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
  /** Korekta: stan „przed” wzięty z bazy (null = nie korekta albo faktura korygowana spoza firmy) */
  correctionBase?: CorrectionBase | null
  /** Korekta faktury pobranej z KSeF: dane faktury korygowanej do zapisania przy korekcie */
  ksefOriginal?: { corrected_number: string; corrected_issue_date: string; corrected_ksef_number: string }
  /** Korekty nie da się przygotować (komunikat dla użytkownika) */
  error?: string
}

export interface CorrectionBase {
  items: ItemInput[]
  /** id ostatniej wystawionej korekty, z której wzięto stan „przed” (null = faktura pierwotna) */
  fromCorrectionId: string | null
}

const BASE_ITEM_FIELDS = 'product_id, name, pkwiu, gtu, unit, quantity, unit_price, discount_pct, vat_rate'

/**
 * Stan „przed” korekty: pozycje „po” ostatniej wystawionej korekty tej faktury, a bez korekt – pozycje
 * faktury pierwotnej. `excludeId` = sama edytowana korekta. Null, gdy faktura korygowana nie należy do firmy.
 */
export async function correctionBaseItems(
  correctedId: string,
  companyId: string,
  excludeId: string | null,
): Promise<CorrectionBase | null> {
  const supabase = createServiceRoleClient()
  const { data: orig } = await supabase
    .from('sales_invoices')
    .select('id, company_id')
    .eq('id', correctedId)
    .maybeSingle()
  if (!orig || orig.company_id !== companyId) return null
  let q = supabase.from('sales_invoices').select('id').eq('corrected_invoice_id', correctedId).eq('status', 'issued')
  if (excludeId) q = q.neq('id', excludeId)
  const { data: kors } = await q.order('created_at', { ascending: false }).limit(1)
  const fromCorrectionId = (kors?.[0]?.id as string | undefined) ?? null
  const { data: rows, error } = await supabase
    .from('sales_invoice_items')
    .select(BASE_ITEM_FIELDS)
    .eq('invoice_id', fromCorrectionId ?? correctedId)
    .eq('is_before', false)
    .order('position')
  if (error) throw new Error(error.message)
  const items = (rows ?? []).map(r => ({
    product_id: (r.product_id as string | null) ?? null,
    name: String(r.name ?? ''),
    pkwiu: (r.pkwiu as string | null) ?? null,
    gtu: (r.gtu as string | null) ?? null,
    unit: (r.unit as string | null) ?? undefined,
    quantity: Number(r.quantity),
    unit_price: Number(r.unit_price),
    discount_pct: Number(r.discount_pct ?? 0),
    vat_rate: String(r.vat_rate),
  })) as ItemInput[]
  return { items, fromCorrectionId }
}

/**
 * Przygotowuje dane faktury przed buildInvoice: rodzaj pozycji, kurs korekty, potwierdzenie klasyfikacji.
 * `stored` = faktura z bazy (przy edycji), `confirm` = prośba o potwierdzenie z formularza.
 */
export async function prepareInvoiceInput(
  input: InvoiceInput,
  opts: { stored?: Record<string, unknown> | null; userId: string; confirm?: boolean },
): Promise<PreparedInput> {
  const supabase = createServiceRoleClient()
  const correctedId = (opts.stored?.corrected_invoice_id as string | null | undefined) ?? input.corrected_invoice_id
  const isCorrection = (isCorrectionKind(input.kind) || isCorrectionKind(opts.stored?.kind)) && !!correctedId
  // Faktura korygowana pobrana z KSeF (wystawiona poza MiSK) – wskazuje ją numer KSeF
  const ksefRef =
    !isCorrection && (isCorrectionKind(input.kind) || isCorrectionKind(opts.stored?.kind))
      ? ((opts.stored ? opts.stored.corrected_ksef_number : input.corrected_ksef_number) as string | null | undefined)
      : null
  let ksefBase: KsefCorrectionBase | null = null
  if (ksefRef) {
    const { loadKsefCorrectionBase } = await import('./ksef-correction')
    const r = await loadKsefCorrectionBase(input.company_id, String(ksefRef), (opts.stored?.id as string) ?? null)
    if ('error' in r) return { input, confirmPatch: null, error: r.error }
    ksefBase = r
  }
  let items = input.items ?? []
  let correctionBase: CorrectionBase | null = null
  if (isCorrection) {
    // Stan „przed” korekty zawsze z bazy: pozycje faktury korygowanej albo stan po ostatniej
    // wystawionej korekcie – nie z formularza
    correctionBase = await correctionBaseItems(correctedId!, input.company_id, (opts.stored?.id as string) ?? null)
    if (correctionBase)
      items = [...items.filter(i => !i.is_before), ...correctionBase.items.map(i => ({ ...i, is_before: true }))]
  }
  if (ksefBase) items = [...items.filter(i => !i.is_before), ...ksefBase.items.map(i => ({ ...i, is_before: true }))]
  const out: InvoiceInput = {
    ...input,
    corrected_ksef_number: ksefBase?.ksef_number ?? null,
    corrected_booked: ksefBase?.booked ?? null,
    corrected_advance: null,
    items: await withSupplyKinds(items, (opts.stored?.company_id as string | undefined) ?? input.company_id),
    // Wynik VIES tylko podpisany przez serwer albo bez zmian względem zapisanej faktury (A-L5)
    ...trustedViesFields(input as Parameters<typeof trustedViesFields>[0], opts.stored),
  }

  // Korekta faktury walutowej: waluta i kurs z faktury pierwotnej (art. 31a ust. 2a ustawy o VAT;
  // SK: kurz pôvodnej faktúry; UA: курс первинної події)
  if (isCorrection) {
    const { data: orig } = await supabase
      .from('sales_invoices')
      .select(
        'id, company_id, kind, currency, exchange_rate, exchange_rate_date, exchange_rate_table, exchange_rate_source, transaction_type, gross_total, order_total, vat_breakdown, advance_invoices',
      )
      .eq('id', correctedId!)
      .maybeSingle()
    if (orig && orig.company_id === input.company_id) {
      out.currency = orig.currency ?? FT_HOME_CURRENCY
      out.kind = correctionKindOf(orig.kind)
      if (out.kind === 'KOR_ZAL') {
        const selfId = (opts.stored?.id as string) ?? null
        const settled = settledCorrectionError(correctedId!, await settledAdvances(input.company_id, selfId))
        if (settled) return { input, confirmPatch: null, error: settled }
        const before = (await advanceStates([orig], selfId)).get(orig.id)!
        out.corrected_advance = { gross: before.gross, breakdown: before.breakdown }
      }
      if (out.kind === 'KOR_ROZ') out.advance_refs = (orig.advance_invoices ?? []) as InvoiceInput['advance_refs']
      if ((orig.currency ?? FT_HOME_CURRENCY) !== FT_HOME_CURRENCY) {
        out.exchange_rate = orig.exchange_rate
        out.exchange_rate_date = orig.exchange_rate_date
        out.exchange_rate_table = orig.exchange_rate_table
        out.exchange_rate_source = (orig.exchange_rate_source as string | null) ?? 'original'
      }
      if (!out.transaction_type && orig.transaction_type) out.transaction_type = orig.transaction_type as string
    }
  }

  if (ksefBase) {
    const o = ksefBase.original
    // Ceny „przed” są takie jak na fakturze (netto albo brutto), waluta i kurs też z niej
    out.calc_from = o.calc_from
    out.currency = o.currency
    if (o.currency !== FT_HOME_CURRENCY && o.fx_rate) {
      out.exchange_rate = o.fx_rate
      out.exchange_rate_date = ksefBase.exchange_rate_date
      out.exchange_rate_table = ksefBase.exchange_rate_table
      out.exchange_rate_source = ksefBase.exchange_rate_source ?? 'original'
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
  return {
    input: out,
    confirmPatch,
    correctionBase,
    ...(ksefBase
      ? {
          ksefOriginal: {
            corrected_number: ksefBase.original.number,
            corrected_issue_date: ksefBase.original.issue_date,
            corrected_ksef_number: ksefBase.ksef_number,
          },
        }
      : {}),
  }
}

/** Prośba o potwierdzenie klasyfikacji: powiadomienie (dzwonek właściciela i księgowej) + znacznik na fakturze. */
export async function requestClassificationConfirm(invoiceId: string, input: InvoiceInput, requestedBy: string | null) {
  const supabase = createServiceRoleClient()
  const cls = classifyTransaction(classificationInput(input))
  const type = cls.type ? transactionLabel(cls.type) : FT_UI.notifyNoType
  const link = withCompany(`/invoices/sales/${invoiceId}/edit`, input.company_id)
  await supabase
    .from('sales_invoices')
    .update({ classification_requested_at: new Date().toISOString() })
    .eq('id', invoiceId)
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
