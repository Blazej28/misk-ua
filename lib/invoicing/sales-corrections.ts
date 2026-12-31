import { createServiceRoleClient } from '@/lib/supabase/server'
import { correctedRef, correctionDelta } from '@/lib/bank/corrections'
import { recalcPayments, type InvoiceSource } from './payments'
import type { PhotoInvoice } from './invoice-photo-core'
import { correctionPaymentNote, sameNumber, CORRECTION_TEXTS } from './sales-corrections-core'
import { safeErrorText } from '@/lib/security/safe-error'
import { rowsIn } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

/**
 * Faktury korygujące SPRZEDAŻY wystawione poza aplikacją (w innym programie):
 *  - z KSeF (ksef_imported_invoices, Subject1, KOR z NrFaKorygowanej),
 *  - z „Przenieś z innego programu” (archived_invoices, invoice_type KOR),
 *  - z wgranego pliku / zdjęcia (Moje dokumenty, WhatsApp) – zapisywane tu jako korekta w archived_invoices.
 * Korekta „in minus” zmniejsza kwotę do zapłaty faktury pierwotnej: wpłata „kompensata” z notatką „Korekta <nr>”.
 * Notatka jest kluczem – ta sama korekta z KSeF i z pliku nie zmniejszy kwoty dwa razy.
 */

type Sb = ReturnType<typeof createServiceRoleClient>

export interface SalesCorrection {
  number: string
  issueDate: string
  gross: number
  correctedNumber: string | null
  correctedKsef?: string | null
  buyerNip?: string | null
}

export interface OriginalRef {
  source: InvoiceSource
  id: string
  number: string
}

/** Faktura pierwotna sprzedaży spoza aplikacji (KSeF, poprzedni program albo plik wpisany jako faktura). */
export async function findSalesOriginal(sb: Sb, companyId: string, c: SalesCorrection): Promise<OriginalRef | null> {
  if (c.correctedKsef) {
    const { data } = await sb
      .from('ksef_imported_invoices')
      .select('id, invoice_number')
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject1')
      .eq('ksef_number', c.correctedKsef)
      .gt('gross_amount', 0)
      .limit(1)
      .maybeSingle()
    if (data)
      return {
        source: 'ksef',
        id: data.id as string,
        number: (data.invoice_number as string) ?? c.correctedNumber ?? '',
      }
  }
  const nr = c.correctedNumber?.trim()
  if (!nr) return null
  const nipOk = (nip: string | null | undefined) =>
    !c.buyerNip || !nip || nip.replace(/\D/g, '') === c.buyerNip.replace(/\D/g, '')
  const [k, a, s] = await Promise.all([
    sb
      .from('ksef_imported_invoices')
      .select('id, invoice_number, buyer_nip')
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject1')
      .ilike('invoice_number', nr)
      .gt('gross_amount', 0)
      .limit(5),
    sb
      .from('archived_invoices')
      .select('id, number, counterparty_nip, invoice_type')
      .eq('company_id', companyId)
      .eq('kind', 'sale')
      .ilike('number', nr)
      .gt('gross_amount', 0)
      .limit(5),
    // Z aplikacji tylko faktury przepisane z pliku/zdjęcia (wystawione w innym programie) – korekty
    // faktur wystawionych w aplikacji robi się w aplikacji
    sb
      .from('sales_invoices')
      .select('id, number, buyer_nip, source_protocol')
      .eq('company_id', companyId)
      .eq('status', 'issued')
      .ilike('number', nr)
      .gt('gross_total', 0)
      .limit(5),
  ])
  const ks = (k.data ?? []).find(r => sameNumber(r.invoice_number as string, nr) && nipOk(r.buyer_nip as string | null))
  if (ks) return { source: 'ksef', id: ks.id as string, number: ks.invoice_number as string }
  const ar = (a.data ?? []).find(
    r => r.invoice_type !== 'KOR' && sameNumber(r.number as string, nr) && nipOk(r.counterparty_nip as string | null),
  )
  if (ar) return { source: 'archive', id: ar.id as string, number: ar.number as string }
  const ap = (s.data ?? []).find(
    r =>
      (r.source_protocol as { kind?: string } | null)?.kind === 'photo' &&
      sameNumber(r.number as string, nr) &&
      nipOk(r.buyer_nip as string | null),
  )
  if (ap) return { source: 'app', id: ap.id as string, number: ap.number as string }
  return null
}

const COL: Record<InvoiceSource, string> = {
  app: 'invoice_id',
  ksef: 'ksef_invoice_id',
  archive: 'archived_invoice_id',
}
const TABLE: Record<InvoiceSource, string> = {
  app: 'sales_invoices',
  ksef: 'ksef_imported_invoices',
  archive: 'archived_invoices',
}

/** Zmniejsza kwotę do zapłaty faktury pierwotnej o korektę in minus. Zwraca kwotę (0 = nic do zrobienia). */
export async function applySalesCorrection(
  sb: Sb,
  companyId: string,
  c: SalesCorrection,
  orig: OriginalRef,
  userId: string | null,
): Promise<number> {
  if (!(c.gross < 0)) return 0
  const note = correctionPaymentNote(c.number)
  const { data: done } = await sb
    .from('sales_invoice_payments')
    .select('id')
    .eq(COL[orig.source], orig.id)
    .eq('note', note)
    .limit(1)
  if (done?.length) return 0
  const grossCol = orig.source === 'app' ? 'gross_total' : 'gross_amount'
  const { data: o } = await sb
    .from(TABLE[orig.source])
    .select(`${grossCol}, paid_amount`)
    .eq('id', orig.id)
    .maybeSingle()
  if (!o) return 0
  const row = o as unknown as Record<string, unknown>
  const delta = correctionDelta(
    { gross: Number(row[grossCol] ?? 0), paid_amount: Number(row.paid_amount ?? 0) },
    c.gross,
  )
  if (delta === null) return 0
  const { error } = await sb.from('sales_invoice_payments').insert({
    company_id: companyId,
    [COL[orig.source]]: orig.id,
    amount: delta,
    payment_date: c.issueDate,
    method: 'compensation',
    kind: 'payment',
    note,
    source: 'import',
    created_by: userId,
  })
  if (error) throw new Error(error.message)
  await recalcPayments({ source: orig.source, id: orig.id })
  return delta
}

/**
 * Wszystkie korekty sprzedaży spoza aplikacji (KSeF i przeniesione z innego programu) bez rozliczenia:
 * wywoływane po pobraniu z KSeF i po imporcie. Zwraca liczbę rozliczonych korekt.
 */
export async function settleSalesCorrections(companyId: string): Promise<number> {
  const sb = createServiceRoleClient()
  const list: SalesCorrection[] = []
  const [k, a] = await Promise.all([
    sb
      .from('ksef_imported_invoices')
      .select('invoice_number, ksef_number, issue_date, gross_amount, buyer_nip, xml_content')
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject1')
      .lt('gross_amount', 0)
      .not('xml_content', 'is', null)
      .order('issue_date', { ascending: false })
      .limit(300),
    sb
      .from('archived_invoices')
      .select('number, issue_date, gross_amount, counterparty_nip, corrected_number')
      .eq('company_id', companyId)
      .eq('kind', 'sale')
      .eq('invoice_type', 'KOR')
      .lt('gross_amount', 0)
      .not('corrected_number', 'is', null)
      .order('issue_date', { ascending: false })
      .limit(300),
  ])
  if (k.error) throw new Error(k.error.message)
  if (a.error) throw new Error(a.error.message)
  // Korekty wystawione w aplikacji (ta sama faktura wraca z KSeF) pomijamy
  const ksefNums = (k.data ?? []).map(r => r.ksef_number as string).filter(Boolean)
  const own = new Set<string>()
  if (ksefNums.length) {
    const { data } = await rowsIn(ksefNums, part =>
      sb.from('sales_invoices').select('ksef_number').eq('company_id', companyId).in('ksef_number', part),
    )
    for (const r of data ?? []) if (r.ksef_number) own.add(r.ksef_number as string)
  }
  for (const r of k.data ?? []) {
    if (own.has(r.ksef_number as string)) continue
    const ref = correctedRef(r.xml_content as string)
    if (!ref || !r.invoice_number) continue
    list.push({
      number: r.invoice_number as string,
      issueDate: r.issue_date as string,
      gross: Number(r.gross_amount),
      correctedNumber: ref.number,
      correctedKsef: ref.ksef,
      buyerNip: r.buyer_nip as string | null,
    })
  }
  for (const r of a.data ?? []) {
    list.push({
      number: r.number as string,
      issueDate: r.issue_date as string,
      gross: Number(r.gross_amount),
      correctedNumber: r.corrected_number as string,
      buyerNip: r.counterparty_nip as string | null,
    })
  }
  let settled = 0
  for (const c of list) {
    const orig = await findSalesOriginal(sb, companyId, c)
    if (!orig) continue
    if ((await applySalesCorrection(sb, companyId, c, orig, null)) > 0) settled++
  }
  return settled
}

export interface FileCorrectionResult {
  archivedId: string | null
  original: OriginalRef | null
  reduced: number
}

/**
 * Faktura korygująca sprzedaży z pliku / zdjęcia (wystawiona w innym programie): zapis jako korekta
 * (lista Sprzedaż, znacznik „import”, bez KSeF) i powiązanie z fakturą pierwotną.
 */
export async function saveFileCorrection(opts: {
  companyId: string
  userId: string | null
  reading: PhotoInvoice
  fileName: string | null
  documentId: string | null
}): Promise<FileCorrectionResult | { error: string }> {
  const { reading: p, companyId } = opts
  if (!p.number) return { error: CORRECTION_TEXTS.noNumber }
  const sb = createServiceRoleClient()
  const issueDate = p.issueDate ?? todayInCountry()
  const gross = p.grossTotal ?? 0
  const net = p.netTotal ?? (p.vatTotal !== null ? Math.round((gross - p.vatTotal) * 100) / 100 : gross)
  const vat = p.vatTotal ?? Math.round((gross - net) * 100) / 100
  const notes = [p.correctionReason ? CORRECTION_TEXTS.reason(p.correctionReason) : null, CORRECTION_TEXTS.fromFile]
    .filter(Boolean)
    .join('. ')
  const { error: upErr } = await sb.from('archived_invoices').upsert(
    {
      company_id: companyId,
      kind: 'sale',
      invoice_type: 'KOR',
      number: p.number,
      issue_date: issueDate,
      sale_date: p.saleDate,
      due_date: p.dueDate,
      counterparty_name: p.buyerName,
      counterparty_nip: p.buyerNip,
      counterparty_address: p.buyerAddress,
      net_amount: net,
      vat_amount: vat,
      gross_amount: gross,
      currency: p.currency,
      corrected_number: p.correctedNumber,
      items: p.items,
      source_format: 'file',
      file_name: opts.fileName,
      created_by: opts.userId,
      notes,
    },
    { onConflict: 'company_id,kind,number,issue_date', ignoreDuplicates: true },
  )
  if (upErr) return { error: safeErrorText(upErr.message) }
  const { data: row } = await sb
    .from('archived_invoices')
    .select('id')
    .eq('company_id', companyId)
    .eq('kind', 'sale')
    .eq('number', p.number)
    .eq('issue_date', issueDate)
    .maybeSingle()
  const c: SalesCorrection = {
    number: p.number,
    issueDate,
    gross,
    correctedNumber: p.correctedNumber,
    buyerNip: p.buyerNip,
  }
  const original = await findSalesOriginal(sb, companyId, c)
  const reduced = original ? await applySalesCorrection(sb, companyId, c, original, opts.userId) : 0
  return { archivedId: (row?.id as string | undefined) ?? null, original, reduced }
}
