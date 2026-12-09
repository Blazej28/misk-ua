import { demoCompanySet } from '@/lib/demo/guard'
import { referralDeductionsFor, recordInvoiceLines } from '@/lib/referral-program/server'
import { invoiceDeductions } from '@/lib/referral-program/core'
import { REF_TEXTS } from '@/lib/referral-program/texts'
import { HOME_CURRENCY } from '@/lib/invoicing/home-currency'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { companiesWithModuleDisabled } from '@/lib/modules/server'
import { emailConfigured } from '@/lib/email/send'
import { sendInvoicesToKsef } from '@/lib/ksef/send-invoices'
import { buildInvoice, issueInvoice, saveItems, type InvoiceInput } from './invoice-service'
import { getPricing, getUsage, previousMonth, usageLines, cleanUsageItems } from '@/lib/billing/usage'
import { getVatRate } from './vat'
import { dueDateByRule } from './payment-terms'
import { paymentRuleForBuyer } from './payment-terms-server'
import {
  appBaseUrl,
  companyTemplates,
  ensureShareToken,
  renderTemplate,
  withPaymentLine,
  sendInvoiceMessage,
  templateVars,
} from './invoice-email'
import { DEFAULT_VAT } from '@/lib/invoicing/home-currency'

/**
 * Faktury cykliczne: harmonogram (recurring_invoices) powiela fakturę wzorcową
 * w dniu next_run — opcjonalnie od razu wystawia, wysyła do KSeF i e-mailem.
 */

export type Frequency = 'weekly' | 'monthly' | 'quarterly' | 'yearly'
export type SaleDateMode = 'issue' | 'prev_month_end' | 'month_end'

const iso = (d: Date) => d.toISOString().slice(0, 10)
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate()

export function addDays(date: string, n: number): string {
  const d = new Date(date + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return iso(d)
}

/** Następny termin; dla miesięcy dzień „kotwicy” (np. 31) przycinamy do końca krótszego miesiąca. */
export function nextRunDate(date: string, freq: Frequency, interval = 1, anchorDay?: number | null): string {
  if (freq === 'weekly') return addDays(date, 7 * interval)
  const months = (freq === 'monthly' ? 1 : freq === 'quarterly' ? 3 : 12) * interval
  const d = new Date(date + 'T12:00:00Z')
  const y = d.getUTCFullYear()
  const m = d.getUTCMonth() + months
  const ty = y + Math.floor(m / 12)
  const tm = ((m % 12) + 12) % 12
  const day = Math.min(anchorDay || d.getUTCDate(), lastDay(ty, tm))
  return iso(new Date(Date.UTC(ty, tm, day, 12)))
}

export function saleDateFor(issue: string, mode: SaleDateMode): string {
  const d = new Date(issue + 'T12:00:00Z')
  const y = d.getUTCFullYear()
  const m = d.getUTCMonth()
  if (mode === 'prev_month_end') return iso(new Date(Date.UTC(y, m, 0, 12)))
  if (mode === 'month_end') return iso(new Date(Date.UTC(y, m, lastDay(y, m), 12)))
  return issue
}

export const FREQUENCY_LABEL: Record<Frequency, string> = {
  weekly: 'co tydzień',
  monthly: 'co miesiąc',
  quarterly: 'co kwartał',
  yearly: 'co rok',
}

type Schedule = Record<string, unknown> & {
  id: string
  company_id: string
  template_invoice_id: string | null
  frequency: Frequency
  interval_count: number
  next_run: string
  anchor_day: number | null
  end_date: string | null
  max_count: number | null
  generated_count: number
  sale_date_mode: SaleDateMode
  payment_days: number
  auto_issue: boolean
  auto_ksef: boolean
  auto_email: boolean
  usage_company_id?: string | null
  usage_items?: string[] | null
  buyer_company_id?: string | null
  service_items?: ServiceItem[] | null
  buyer_email?: string | null
  service_exemption_basis?: string | null
}

/** Pozycja faktury za usługi biura (harmonogram bez faktury wzorcowej). */
export interface ServiceItem {
  name: string
  quantity: number
  unit: string
  unit_price: number
  vat_rate: string
}

const MONTHS = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień']

/** „{okres}” w nazwie pozycji → miesiąc sprzedaży, np. „październik 2026”. */
export function fillPeriod(name: string, saleDate: string): string {
  const d = new Date(saleDate + 'T12:00:00Z')
  return name.replace(/\{okres\}/gi, `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`)
}

/**
 * Faktura za usługi biura: dane nabywcy z karty firmy-klienta (aktualne w dniu wystawienia),
 * konto bankowe domyślne wystawcy, pozycje z harmonogramu.
 */
async function serviceTemplate(s: Schedule): Promise<{ tpl: Record<string, unknown>; items: Record<string, unknown>[] } | { error: string }> {
  const supabase = createServiceRoleClient()
  const [{ data: buyer }, { data: acc }] = await Promise.all([
    supabase.from('companies').select('name, nip, street, address, postal_code, city, deleted_at').eq('id', s.buyer_company_id!).maybeSingle(),
    supabase.from('company_bank_accounts').select('id').eq('company_id', s.company_id).order('is_default', { ascending: false }).limit(1),
  ])
  if (!buyer || buyer.deleted_at) return { error: 'Firma-klient została usunięta' }
  const items = (s.service_items ?? []).map(i => ({ ...i }))
  if (!items.length) return { error: 'Harmonogram nie ma pozycji' }
  return {
    tpl: {
      currency: 'UAH',
      calc_from: 'net',
      payment_method: 'transfer',
      bank_account_id: acc?.[0]?.id ?? null,
      buyer_id_type: 'NIP',
      buyer_nip: buyer.nip,
      buyer_name: buyer.name,
      buyer_address: buyer.street || buyer.address || null,
      buyer_postal_code: buyer.postal_code,
      buyer_city: buyer.city,
      buyer_country: 'PL',
      buyer_email: s.buyer_email ?? null,
      exemption_basis: s.service_exemption_basis ?? null,
    },
    items,
  }
}

/** Tworzy jedną fakturę z harmonogramu (na dzień next_run) i przesuwa harmonogram. */
export async function generateFromSchedule(s: Schedule): Promise<{ invoiceId?: string; number?: string; error?: string }> {
  const supabase = createServiceRoleClient()
  const fail = async (error: string) => {
    await supabase
      .from('recurring_invoices')
      .update({ last_error: error, last_run_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', s.id)
    return { error }
  }
  let tpl: Record<string, any> | null = null
  let items: Record<string, any>[] | null = null
  const isService = !s.template_invoice_id && !!s.buyer_company_id
  if (isService) {
    const r = await serviceTemplate(s)
    if ('error' in r) return fail(r.error)
    tpl = r.tpl
    items = r.items
  } else {
    if (!s.template_invoice_id) return fail('Faktura wzorcowa została usunięta')
    const [{ data: t }, { data: its }] = await Promise.all([
      supabase.from('sales_invoices').select('*').eq('id', s.template_invoice_id).maybeSingle(),
      supabase.from('sales_invoice_items').select('*').eq('invoice_id', s.template_invoice_id).eq('is_before', false).order('position'),
    ])
    tpl = t
    items = its
  }
  if (!tpl) return fail('Faktura wzorcowa została usunięta')

  const issueDate = s.next_run
  const saleDate = saleDateFor(issueDate, s.sale_date_mode)
  const templateItems = (items ?? []).map(i => ({
    product_id: i.product_id ?? null,
    name: isService ? fillPeriod(String(i.name), saleDate) : i.name,
    pkwiu: i.pkwiu ?? null,
    gtu: i.gtu ?? null,
    unit: i.unit,
    quantity: i.quantity,
    unit_price: i.unit_price,
    discount_pct: i.discount_pct ?? 0,
    vat_rate: i.vat_rate,
  }))

  // Zużycie firmy-klienta za poprzedni miesiąc (faktury, WhatsApp, tokeny AI) jako dodatkowe pozycje.
  // Ceny z cennika wystawcy są netto; stawka VAT jak w pierwszej pozycji wzoru (abonament).
  const usageItems = cleanUsageItems(s.usage_items)
  let usageNote: string | null = null
  if (s.usage_company_id && usageItems.length > 0) {
    try {
      const month = previousMonth(issueDate)
      const [usage, pricing] = await Promise.all([getUsage(s.usage_company_id, month), getPricing(s.company_id)])
      const vat = String(items?.[0]?.vat_rate ?? DEFAULT_VAT)
      const gross = tpl.calc_from === 'gross'
      for (const l of usageLines(usageItems, usage, pricing, month)) {
        const price = gross ? Math.round(l.unit_price * (1 + getVatRate(vat).percent / 100) * 10000) / 10000 : l.unit_price
        templateItems.push({
          product_id: null,
          name: l.name,
          pkwiu: null,
          gtu: null,
          unit: l.unit,
          quantity: l.quantity,
          unit_price: price,
          discount_pct: 0,
          vat_rate: vat,
        })
      }
    } catch (e) {
      usageNote = `Nie doliczono zużycia: ${(e as Error).message}`
    }
  }

  // Program polecający (tylko faktury MiSK): rabat poleconej firmy i odliczenie prowizji polecającego, najwyżej do zera
  const referralLines: { kind: 'discount' | 'credit'; codeId: string | null; amountNet: number; currency: string }[] = []
  try {
    const ded = await referralDeductionsFor(s.company_id, s.buyer_company_id ?? s.usage_company_id ?? null)
    if (ded) {
      const vat = String(templateItems[0]?.vat_rate ?? '20')
      const gross = tpl.calc_from === 'gross'
      const toNet = (v: number) => (gross ? Math.round((v / (1 + getVatRate(vat).percent / 100)) * 100) / 100 : v)
      const subtotal = templateItems.reduce(
        (sum, i) => sum + Number(i.quantity) * Number(i.unit_price) * (1 - Number(i.discount_pct ?? 0) / 100),
        0,
      )
      const { discount, credit } = invoiceDeductions(subtotal, ded.discountPct, gross ? Infinity : ded.credit?.balance ?? 0)
      // Saldo jest netto: przy fakturze od brutto przeliczamy je na brutto, żeby odjąć tyle samo netto
      const creditAmount = gross && ded.credit
        ? Math.min(Math.round(ded.credit.balance * (1 + getVatRate(vat).percent / 100) * 100) / 100, Math.round((subtotal - discount) * 100) / 100)
        : credit
      const line = (name: string, amount: number) => ({
        product_id: null, name, pkwiu: null, gtu: null, unit: 'посл.', quantity: 1, unit_price: -amount, discount_pct: 0, vat_rate: vat,
      })
      const currency = String(tpl.currency ?? HOME_CURRENCY)
      if (discount > 0) {
        templateItems.push(line(REF_TEXTS.discountLine(ded.discountPct), discount))
        referralLines.push({ kind: 'discount', codeId: null, amountNet: toNet(discount), currency })
      }
      if (ded.credit && creditAmount > 0) {
        templateItems.push(line(REF_TEXTS.creditLine, creditAmount))
        referralLines.push({ kind: 'credit', codeId: ded.credit.codeId, amountNet: Math.min(toNet(creditAmount), ded.credit.balance), currency })
      }
    }
  } catch (e) {
    usageNote = [usageNote, `Program polecający: ${(e as Error).message}`].filter(Boolean).join('; ')
  }

  // Termin z umowy z kontrahentem (kartoteka kontrahenta → „Opcje dodatkowe”) ma pierwszeństwo przed „X dni” harmonogramu
  const termRule = await paymentRuleForBuyer(s.company_id, { nip: tpl.buyer_nip ?? null, tax_id: tpl.buyer_tax_id ?? null, name: tpl.buyer_name ?? null }).catch(() => null)
  const input: InvoiceInput = {
    ...(tpl as unknown as InvoiceInput),
    company_id: s.company_id,
    kind: 'VAT',
    issue_date: issueDate,
    sale_date: saleDate,
    due_date: termRule ? dueDateByRule(issueDate, termRule) : addDays(issueDate, s.payment_days ?? 14),
    payment_status: 'unpaid',
    paid_amount: 0,
    corrected_invoice_id: null,
    // Kurs waluty z dnia poprzedzającego nową sprzedaż trzeba pobrać ponownie — zostawiamy wzorcowy tylko dla szkicu
    items: templateItems,
  }
  const issueNow = s.auto_issue && tpl.currency === 'UAH'
  const built = buildInvoice(input, issueNow)
  if ('errors' in built) return fail(built.errors.join('; '))
  const { data: created, error } = await supabase
    .from('sales_invoices')
    .insert({ ...built.row, status: 'draft', recurring_id: s.id, created_by: 'recurring', created_via: 'recurring' })
    .select('id')
    .single()
  if (error) return fail(error.message)
  const itemsErr = await saveItems(created.id, built.items)
  if (itemsErr) {
    await supabase.from('sales_invoices').delete().eq('id', created.id)
    return fail(itemsErr)
  }
  if (referralLines.length) await recordInvoiceLines(created.id, referralLines)

  let number: string | undefined
  let note: string | null = usageNote
  if (issueNow) {
    const r = await issueInvoice(created.id, 'recurring')
    if ('error' in r) note = `Utworzono szkic, nie wystawiono: ${r.error}`
    else number = r.number
  } else if (s.auto_issue) {
    note = 'Рахунок в іноземній валюті: створено чернетку, вкажіть курс НБУ і виставте вручну'
  }

  if (number && s.auto_ksef) {
    try {
      // Wysyłka tylko własnym dostępem: idzie tokenem osoby, która ustawiła fakturę cykliczną
      const [res] = await sendInvoicesToKsef(s.company_id, [created.id], { actorUserId: typeof s.created_by === 'string' ? s.created_by : null })
      if (res && (res.status === 'rejected' || res.status === 'error')) note = `KSeF: ${res.message ?? res.status}`
    } catch (e) {
      note = `KSeF: ${(e as Error).message}`
    }
  }

  if (number && s.auto_email && tpl.buyer_email && emailConfigured()) {
    const { data: inv } = await supabase.from('sales_invoices').select('*').eq('id', created.id).single()
    const t = await companyTemplates(s.company_id)
    const token = await ensureShareToken(created.id)
    const link = `${appBaseUrl()}/f/${token}`
    const vars = await templateVars(inv, link)
    const r = await sendInvoiceMessage({
      invoice: inv,
      kind: 'invoice',
      to: String(tpl.buyer_email).split(/[\s,;]+/).filter(Boolean),
      cc: t.copyToSelf && t.sellerEmail ? [t.sellerEmail] : [],
      subject: renderTemplate(t.invoice.subject, vars),
      body: withPaymentLine(renderTemplate(t.invoice.body, vars), vars),
      link,
      replyTo: t.replyTo,
      userId: 'recurring',
    })
    if (!r.ok) note = `E-mail: ${r.error}`
  }

  const count = Number(s.generated_count ?? 0) + 1
  const next = nextRunDate(s.next_run, s.frequency, s.interval_count, s.anchor_day)
  const finished = (s.max_count && count >= s.max_count) || (s.end_date && next > s.end_date)
  await supabase
    .from('recurring_invoices')
    .update({
      generated_count: count,
      next_run: next,
      active: !finished,
      last_run_at: new Date().toISOString(),
      last_invoice_id: created.id,
      last_error: note,
      updated_at: new Date().toISOString(),
    })
    .eq('id', s.id)
  return { invoiceId: created.id, number, error: note ?? undefined }
}

/** Cron: wszystkie harmonogramy z terminem do dziś (najwyżej 3 zaległe faktury na harmonogram na przebieg). */
export async function runRecurringInvoices(deadline: number, today = new Date().toISOString().slice(0, 10)) {
  const supabase = createServiceRoleClient()
  const out = { schedules: 0, created: 0, errors: 0 }
  const { data } = await supabase
    .from('recurring_invoices')
    .select('*')
    .eq('active', true)
    .lte('next_run', today)
    .order('next_run')
    .limit(200)
  // Firmy z wyłączonymi fakturami cyklicznymi: harmonogramy czekają, aż moduł zostanie włączony
  const companyIds = [...new Set((data ?? []).map(r => r.company_id as string))]
  const paused = await companiesWithModuleDisabled(companyIds, 'recurring')
  // Firmy demo: harmonogramy są tylko do pokazania, nic nie wystawiamy ani nie wysyłamy
  const demo = await demoCompanySet(companyIds)
  for (const row of data ?? []) {
    if (paused.has(row.company_id as string) || demo.has(row.company_id as string)) continue
    let s = row as Schedule
    out.schedules++
    for (let i = 0; i < 3 && s.next_run <= today && Date.now() < deadline; i++) {
      const r = await generateFromSchedule(s)
      if (r.invoiceId) out.created++
      if (r.error) out.errors++
      if (!r.invoiceId) break
      const { data: fresh } = await supabase.from('recurring_invoices').select('*').eq('id', s.id).single()
      if (!fresh?.active) break
      s = fresh as Schedule
    }
    if (Date.now() > deadline) break
  }
  return out
}
