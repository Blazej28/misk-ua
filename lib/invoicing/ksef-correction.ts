import { createServiceRoleClient } from '@/lib/supabase/server'
import { ensureInvoiceXml } from '@/lib/ksef/invoice-xml'
import { safeErrorText } from '@/lib/security/safe-error'
import { KsefCopyError } from './ksef-copy'
import { addCorrections, ksefXmlToCorrection, type KsefCorrectionOriginal } from './ksef-correction-core'
import type { VatBreakdownRow } from './calc'

/**
 * Faktura sprzedaży pobrana z KSeF jako faktura korygowana. Korektę wiąże z nią numer KSeF
 * (sales_invoices.corrected_ksef_number), bo corrected_invoice_id wskazuje tylko faktury wystawione w MiSK.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface KsefCorrectionItem {
  name: string
  unit: string
  quantity: number
  unit_price: number
  discount_pct: number
  vat_rate: string
  product_id: string | null
  pkwiu: string | null
  gtu: string | null
}

export interface KsefCorrectionBase {
  id: string
  ksef_number: string
  project_id: string | null
  original: KsefCorrectionOriginal
  exchange_rate_date: string | null
  exchange_rate_table: string | null
  exchange_rate_source: string | null
  /** Stan „przed”: pozycje faktury albo pozycje po ostatniej wystawionej korekcie */
  items: KsefCorrectionItem[]
  /** Kwoty „przed” wg stawek */
  booked: VatBreakdownRow[]
  last_correction: { id: string; number: string | null } | null
}

/** Sama faktura z KSeF (bez wcześniejszych korekt). `ref` = id pobranej faktury albo numer KSeF. */
async function loadOriginal(companyId: string, ref: string) {
  const supabase = createServiceRoleClient()
  const { data: inv, error } = await supabase
    .from('ksef_imported_invoices')
    .select(
      'id, company_id, ksef_number, xml_content, due_date, project_id, exchange_rate, exchange_rate_date, exchange_rate_table, exchange_rate_source',
    )
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject1')
    .eq(UUID.test(ref) ? 'id' : 'ksef_number', ref)
    .limit(1)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!inv?.ksef_number) return { error: 'Nie znaleziono faktury korygowanej' }
  let xml: string
  try {
    xml = await ensureInvoiceXml(inv)
  } catch (e) {
    return { error: `Nie udało się pobrać treści faktury z KSeF: ${safeErrorText((e as Error).message)}` }
  }
  try {
    const original = ksefXmlToCorrection(xml, {
      dueDate: inv.due_date,
      exchangeRate: Number(inv.exchange_rate) || null,
    })
    return { inv, original }
  } catch (e) {
    return { error: e instanceof KsefCopyError ? e.message : 'Nie udało się odczytać faktury z KSeF' }
  }
}

/** Nabywca z faktury korygowanej (kontrola zmiany NIP i Podmiot2K w XML). */
export async function ksefOriginalBuyer(companyId: string, ksefNumber: string): Promise<KsefCorrectionOriginal | null> {
  const r = await loadOriginal(companyId, ksefNumber)
  return r.original ?? null
}

export async function loadKsefCorrectionBase(
  companyId: string,
  ref: string,
  excludeId: string | null = null,
): Promise<KsefCorrectionBase | { error: string }> {
  const r = await loadOriginal(companyId, ref)
  if (!r.original) return { error: r.error }
  const { inv, original } = r
  const ksefNumber = String(inv.ksef_number)
  const supabase = createServiceRoleClient()

  const [own, kors, outside] = await Promise.all([
    supabase
      .from('sales_invoices')
      .select('id')
      .eq('company_id', companyId)
      .eq('ksef_number', ksefNumber)
      .neq('status', 'cancelled')
      .limit(1),
    supabase
      .from('sales_invoices')
      .select('id, number, status, ksef_number, vat_breakdown')
      .eq('company_id', companyId)
      .eq('kind', 'KOR')
      .eq('corrected_ksef_number', ksefNumber)
      .order('created_at'),
    supabase
      .from('ksef_imported_invoices')
      .select('invoice_number, ksef_number')
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject1')
      .neq('ksef_number', ksefNumber)
      .ilike('xml_content', `%${ksefNumber}%`)
      .limit(50),
  ])
  const dbErr = own.error ?? kors.error ?? outside.error
  if (dbErr) throw new Error(dbErr.message)
  if (own.data?.length)
    return { error: 'Ta faktura jest wystawiona w MiSK. Otwórz ją w Sprzedaży i wybierz „Wystaw korektę”.' }

  // Korekta z innego programu: nie znamy stanu po niej, więc „przed” byłoby błędne
  const mine = new Set((kors.data ?? []).map(k => k.ksef_number).filter(Boolean))
  const foreign = (outside.data ?? []).find(k => !mine.has(k.ksef_number))
  if (foreign)
    return {
      error: `Do tej faktury jest już korekta ${foreign.invoice_number ?? ''} wystawiona w innym programie. Kolejną korektę wystaw w tamtym programie.`,
    }

  const issued = (kors.data ?? []).filter(k => k.status === 'issued' && k.id !== excludeId)
  const last = issued.at(-1) ?? null
  let items: KsefCorrectionItem[] = original.items.map(i => ({
    name: i.name,
    unit: i.unit,
    quantity: Number(i.quantity),
    unit_price: Number(i.unit_price),
    discount_pct: 0,
    vat_rate: i.vat_rate,
    product_id: null,
    pkwiu: null,
    gtu: i.gtu,
  }))
  if (last) {
    const { data: rows, error } = await supabase
      .from('sales_invoice_items')
      .select('product_id, name, pkwiu, gtu, unit, quantity, unit_price, discount_pct, vat_rate')
      .eq('invoice_id', last.id)
      .eq('is_before', false)
      .order('position')
    if (error) throw new Error(error.message)
    items = (rows ?? []).map(i => ({
      name: String(i.name ?? ''),
      unit: String(i.unit ?? 'szt.'),
      quantity: Number(i.quantity),
      unit_price: Number(i.unit_price),
      discount_pct: Number(i.discount_pct ?? 0),
      vat_rate: String(i.vat_rate),
      product_id: (i.product_id as string | null) ?? null,
      pkwiu: (i.pkwiu as string | null) ?? null,
      gtu: (i.gtu as string | null) ?? null,
    }))
  }
  return {
    id: String(inv.id),
    ksef_number: ksefNumber,
    project_id: (inv.project_id as string | null) ?? null,
    original,
    exchange_rate_date: (inv.exchange_rate_date as string | null) ?? null,
    exchange_rate_table: (inv.exchange_rate_table as string | null) ?? null,
    exchange_rate_source: (inv.exchange_rate_source as string | null) ?? null,
    items,
    booked: addCorrections(
      original.booked,
      original.items.map(i => i.vat_rate),
      issued.map(k => (k.vat_breakdown ?? []) as VatBreakdownRow[]),
    ),
    last_correction: last ? { id: String(last.id), number: last.number as string | null } : null,
  }
}
