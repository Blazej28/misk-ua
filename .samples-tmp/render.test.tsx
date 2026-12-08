import { it } from 'vitest'
import fs from 'fs'
import path from 'path'
import { renderToStaticMarkup } from 'react-dom/server'
import { InvoicePreview } from '@/components/invoicing/invoice-preview'
import { calcInvoice, sumBreakdown } from '@/lib/invoicing/calc'
import { classifyTransaction } from '@/lib/invoicing/foreign-trade'

const OUT = process.env.OUT!
const COUNTRY = process.env.COUNTRY ?? 'PL'
const samples = JSON.parse(fs.readFileSync(process.env.SAMPLES!, 'utf8')) as {
  file: string
  invoice: Record<string, unknown>
  items: { name: string; unit: string; quantity: number; unit_price: number; vat_rate: string; is_before?: boolean }[]
}[]

it('render', () => {
  for (const s of samples) {
    const rate = (s.invoice.exchange_rate as number) || null
    const after = s.items.filter(i => !i.is_before)
    const before = s.items.filter(i => i.is_before)
    const ca = calcInvoice(after, 'net', rate)
    const cb = calcInvoice(before, 'net', rate)
    const items = [...after.map((it, i) => ({ ...it, id: `a${i}`, ...ca.items[i] })), ...before.map((it, i) => ({ ...it, id: `b${i}`, ...cb.items[i] }))]
    let breakdown = ca.breakdown
    if (before.length) {
      breakdown = ca.breakdown.map(r => {
        const b = cb.breakdown.find(x => x.rate === r.rate)
        return { ...r, net: r.net - (b?.net ?? 0), vat: r.vat - (b?.vat ?? 0), gross: r.gross - (b?.gross ?? 0), vat_pln: (r.vat_pln ?? 0) - (b?.vat_pln ?? 0) }
      })
    }
    const t = sumBreakdown(breakdown)
    const cls = classifyTransaction({ ...(s.invoice as object), items: after.map(i => ({ vat_rate: i.vat_rate })) })
    const inv = {
      status: 'issued', payment_status: 'unpaid', paid_amount: 0, calc_from: 'net', kind: 'VAT', split_payment: false, cash_method: false,
      ...s.invoice,
      reverse_charge: cls.reverseCharge,
      net_total: t.net, vat_total: t.vat, gross_total: t.gross, vat_total_pln: rate ? t.vat_pln : null, vat_breakdown: breakdown,
    }
    const html = renderToStaticMarkup(<InvoicePreview invoice={inv as never} items={items as never} />)
    fs.writeFileSync(path.join(OUT, `${s.file}.html`), html)
  }
  console.log('rendered', samples.length, COUNTRY)
})
