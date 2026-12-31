/**
 * Raport miesięczny sprzedaży internetowej dla księgowej: sprzedaż z platform, faktury, rozliczenia operatorów
 * (wpłaty, zwroty, prowizje i opłaty, wypłaty na rachunek), koszt sprzedanego towaru (FIFO), stan magazynu
 * i lista spraw do sprawdzenia przed zamknięciem miesiąca.
 */

import { APP_LOCALE } from '@/lib/country'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { fifoReport, type FifoReport } from '@/lib/warehouse/sales-out'
import { groupPayouts, type OpLite } from './settlement-core'
import { SHOP_TEXTS as T } from './texts'
import { round2 } from '@/lib/utils'
import { noFormula } from '@/lib/security/csv-safe'
import { allRows } from '@/lib/supabase/fetch-all'

const num = (v: unknown) => Number(v) || 0

export interface ProviderSummary {
  provider: string
  name: string
  payments: number
  paymentsCount: number
  paymentsWithoutInvoice: number
  refunds: number
  fees: number
  payouts: number
  payoutsCount: number
  payoutsOnStatement: number
  payoutsPending: number
  other: number
}

export interface MonthReport {
  month: string
  from: string
  to: string
  orders: {
    count: number
    total: number
    withInvoice: number
    withoutInvoice: number
    withoutInvoiceTotal: number
    invoiceRequiredMissing: number
    byPlatform: Record<string, { count: number; total: number }>
  }
  providers: ProviderSummary[]
  fifo: FifoReport | null
  fifoError: string | null
  checks: { level: 'warn' | 'info'; text: string }[]
}

export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` }
}

export async function monthReport(companyId: string, month: string): Promise<MonthReport> {
  const { from, to } = monthRange(month)
  const supabase = createServiceRoleClient()
  const [{ data: orders, error: oe }, { data: ops, error: pe }] = await Promise.all([
    allRows(
      supabase
        .from('shop_orders')
        .select('platform, total, invoice_id, invoice_required, ignored, status')
        .eq('company_id', companyId)
        .gte('order_date', from)
        .lte('order_date', to),
    ),
    allRows(
      supabase
        .from('shop_settlement_ops')
        .select('id, provider, kind, occurred_at, amount, fee, wallet, status, bank_transaction_id')
        .eq('company_id', companyId)
        .gte('op_date', from)
        .lte('op_date', to),
    ),
  ])
  if (oe) throw oe
  if (pe) throw pe
  const live = (orders ?? []).filter(o => !o.ignored && o.status !== 'CANCELLED')
  const byPlatform: Record<string, { count: number; total: number }> = {}
  for (const o of live) {
    const p = (byPlatform[o.platform as string] ??= { count: 0, total: 0 })
    p.count++
    p.total = round2(p.total + num(o.total))
  }
  const without = live.filter(o => !o.invoice_id)
  const ordersSummary = {
    count: live.length,
    total: round2(live.reduce((s, o) => s + num(o.total), 0)),
    withInvoice: live.length - without.length,
    withoutInvoice: without.length,
    withoutInvoiceTotal: round2(without.reduce((s, o) => s + num(o.total), 0)),
    invoiceRequiredMissing: without.filter(o => o.invoice_required).length,
    byPlatform,
  }

  const providers = new Map<string, ProviderSummary>()
  const get = (p: string) => {
    if (!providers.has(p))
      providers.set(p, {
        provider: p,
        name: T.providerName(p),
        payments: 0,
        paymentsCount: 0,
        paymentsWithoutInvoice: 0,
        refunds: 0,
        fees: 0,
        payouts: 0,
        payoutsCount: 0,
        payoutsOnStatement: 0,
        payoutsPending: 0,
        other: 0,
      })
    return providers.get(p)!
  }
  for (const o of ops ?? []) {
    const s = get(o.provider as string)
    const amount = num(o.amount)
    if (o.fee) s.fees = round2(s.fees + num(o.fee))
    if (o.kind === 'payment') {
      s.payments = round2(s.payments + amount)
      s.paymentsCount++
      if (o.status === 'new') s.paymentsWithoutInvoice++
    } else if (o.kind === 'refund') s.refunds = round2(s.refunds + amount)
    else if (o.kind === 'fee') s.fees = round2(s.fees + amount)
    else if (o.kind === 'payout') {
      s.payouts = round2(s.payouts + Math.abs(amount))
      s.payoutsCount++
      if (o.bank_transaction_id) s.payoutsOnStatement++
      else s.payoutsPending++
    } else s.other = round2(s.other + amount)
  }
  // PayU (osobny moduł „PayU – wpłaty klientów”)
  const { data: payu } = await allRows(
    supabase
      .from('payu_transactions')
      .select('kind, amount, commission, status, bank_transaction_id')
      .eq('company_id', companyId)
      .gte('op_date', from)
      .lte('op_date', to),
  )
  for (const o of payu ?? []) {
    const s = get('payu')
    const amount = num(o.amount)
    if (o.commission) s.fees = round2(s.fees - Math.abs(num(o.commission)))
    if (o.kind === 'payment') {
      s.payments = round2(s.payments + amount)
      s.paymentsCount++
      if (o.status === 'new') s.paymentsWithoutInvoice++
    } else if (o.kind === 'refund') s.refunds = round2(s.refunds - Math.abs(amount))
    else if (o.kind === 'commission') s.fees = round2(s.fees - Math.abs(amount))
    else if (o.kind === 'payout') {
      s.payouts = round2(s.payouts + Math.abs(amount))
      s.payoutsCount++
      if (o.bank_transaction_id) s.payoutsOnStatement++
      else s.payoutsPending++
    }
  }
  // UA: PayU немає (LiqPay / WayForPay – як звичайні оператори вище)

  let fifo: FifoReport | null = null
  let fifoError: string | null = null
  try {
    fifo = await fifoReport(companyId, from, to)
  } catch (e) {
    fifoError = (e as Error).message
  }

  // Różnice między wypłatą a operacjami, z których się składa (np. blokady, saldo sprzed okresu)
  const lite: OpLite[] = (ops ?? []).map(o => ({
    id: o.id,
    provider: o.provider,
    kind: o.kind,
    occurredAt: o.occurred_at,
    amount: num(o.amount),
    fee: o.fee == null ? null : num(o.fee),
    wallet: o.wallet,
  }))
  const diffs = groupPayouts(lite).groups.filter(g => g.opIds.length > 0 && Math.abs(g.difference) >= 0.01)

  const checks: MonthReport['checks'] = []
  const fmt = (n: number) => n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  if (ordersSummary.invoiceRequiredMissing)
    checks.push({
      level: 'warn',
      text: `${ordersSummary.invoiceRequiredMissing} замовлень від фірм (з ЄДРПОУ) ще не мають рахунку.`,
    })
  if (ordersSummary.withoutInvoice - ordersSummary.invoiceRequiredMissing > 0)
    checks.push({
      level: 'info',
      text: `${ordersSummary.withoutInvoice - ordersSummary.invoiceRequiredMissing} замовлень без рахунку (${fmt(ordersSummary.withoutInvoiceTotal)} грн разом з наведеними вище) – дохід ФОП / продаж однаково враховується в книзі обліку доходів; для оплат карткою на сайті перевірте вимоги щодо ПРРО (фіскальних чеків).`,
    })
  for (const p of providers.values()) {
    if (p.paymentsWithoutInvoice)
      checks.push({ level: 'warn', text: `${p.name}: ${p.paymentsWithoutInvoice} оплат без привʼязаного рахунку.` })
    if (p.payoutsPending)
      checks.push({
        level: 'warn',
        text: `${p.name}: ${p.payoutsPending} виплат ще немає у банківській виписці (завантажте виписку або перевірте рахунок).`,
      })
    if (p.refunds)
      checks.push({
        level: 'info',
        text: `${p.name}: повернення покупцям ${fmt(Math.abs(p.refunds))} грн – перевірте, чи є коригування.`,
      })
  }
  for (const d of diffs.slice(0, 10))
    checks.push({
      level: 'info',
      text: `${T.providerName(d.provider)}: виплата від ${d.occurredAt.slice(0, 10)} (${fmt(d.amount)} грн) відрізняється від суми операцій на ${fmt(d.difference)} грн (операції з попереднього періоду, блокування або комісії, утримані з балансу).`,
    })
  if (fifo?.unmatched)
    checks.push({
      level: 'warn',
      text: `Склад: ${fifo.unmatched} рахунків продажу мають позиції, не розпізнані на складі – вкажіть товар у вкладці «Собівартість продажу (FIFO)».`,
    })
  if (fifo?.shortages.length)
    checks.push({
      level: 'warn',
      text: `Склад: ${fifo.shortages.length} продажів понад залишок (товар продано до оприбуткування поставки) – відсутню кількість оцінено за останньою ціною закупівлі.`,
    })
  if (fifo && fifo.unpricedQty > 0)
    checks.push({
      level: 'warn',
      text: `Склад: частина проданого товару (${fifo.unpricedQty} шт.) не має ціни закупівлі – собівартість занижена.`,
    })
  if (fifoError) checks.push({ level: 'warn', text: `Собівартість продажу (FIFO) не пораховано: ${fifoError}` })

  return { month, from, to, orders: ordersSummary, providers: [...providers.values()], fifo, fifoError, checks }
}

/** CSV (średnik, przecinek dziesiętny – otwiera się w Excelu po polsku). */
export function reportCsv(r: MonthReport): string {
  const n = (v: number) => v.toFixed(2).replace('.', ',')
  const q = (s: string) => `"${noFormula(s).replace(/"/g, '""')}"`
  const rows: string[][] = [
    ['Звіт продажу через інтернет', r.month],
    [],
    ['Замовлення', String(r.orders.count), n(r.orders.total)],
    ['з рахунком', String(r.orders.withInvoice)],
    ['без рахунку', String(r.orders.withoutInvoice), n(r.orders.withoutInvoiceTotal)],
    [],
    [
      'Оператор',
      'Оплати',
      'Кількість оплат',
      'Без рахунку',
      'Повернення',
      'Комісії та збори',
      'Виплати на рахунок',
      'Виплат у виписці',
      'Виплат без виписки',
    ],
    ...r.providers.map(p => [
      p.name,
      n(p.payments),
      String(p.paymentsCount),
      String(p.paymentsWithoutInvoice),
      n(p.refunds),
      n(p.fees),
      n(p.payouts),
      String(p.payoutsOnStatement),
      String(p.payoutsPending),
    ]),
    [],
  ]
  if (r.fifo) {
    rows.push(
      ['Собівартість проданого товару (FIFO)', n(r.fifo.cogs)],
      ['Вартість складу на кінець місяця (FIFO)', n(r.fifo.stockValue)],
      ['Інші видачі зі складу', n(r.fifo.otherIssues)],
      [],
    )
    rows.push(['Товар', 'Продано', 'Собівартість', 'Залишок на кінець', 'Вартість'])
    for (const i of r.fifo.items)
      rows.push([i.name, String(i.soldQty).replace('.', ','), n(i.cogs), String(i.stock).replace('.', ','), n(i.value)])
    rows.push([])
  }
  rows.push(['Перевірити'])
  for (const c of r.checks) rows.push([c.text])
  return '﻿' + rows.map(r => r.map(c => (/[;"\n]/.test(c) ? q(c) : c)).join(';')).join('\r\n')
}
