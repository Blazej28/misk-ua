import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { buildVatRegister } from '@/lib/jpk/vat-register'
import { loadJpkSettings } from '@/lib/jpk/jpk-service'
import { badDebts, vat27, vatUe, type BadDebtInvoice } from '@/lib/vat/informacje'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const r2 = (n: number) => Math.round(n * 100) / 100

/**
 * GET /api/vat-informacje?company_id&month=YYYY-MM[&earlier=1]
 * VAT-UE (miesięcznie), VAT-27 (za okres rozliczeniowy VAT), ulga na złe długi: sprzedaż (art. 89a, VAT-ZD)
 * i zakupy niezapłacone 90 dni po terminie (art. 89b — obowiązek korekty odliczenia).
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const ym = /^\d{4}-\d{2}$/.test(sp.get('month') ?? '') ? sp.get('month')! : new Date().toISOString().slice(0, 7)
  const [y, m] = ym.split('-').map(Number)
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  try {
    const settings = await loadJpkSettings(companyId!)
    const quarterly = settings.jpk_period === 'K'
    const months = quarterly ? [0, 1, 2].map(i => Math.floor((m - 1) / 3) * 3 + 1 + i) : [m]
    const regs = await Promise.all(months.map(mm => buildVatRegister(companyId!, y, mm, settings.jpk_tax_basis)))
    const monthReg = regs.find(r => r.month === m)!
    const ue = vatUe([monthReg])

    // złe długi — szukamy faktur z terminem płatności co najmniej 90 dni przed końcem miesiąca
    const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
    const dueTo = new Date(new Date(end + 'T12:00:00Z').getTime() - 90 * 86400000).toISOString().slice(0, 10)
    const issuedFrom = `${y - 4}-01-01`
    const [{ data: sales }, { data: purch }] = await Promise.all([
      supabase
        .from('sales_invoices')
        .select('id, kind, number, issue_date, due_date, currency, exchange_rate, net_total, vat_total, vat_total_pln, gross_total, buyer_nip, buyer_name, payment_status')
        .eq('company_id', companyId!)
        .eq('status', 'issued')
        .not('kind', 'in', '(PRO,ZAL,KOR_ZAL)')
        .neq('payment_status', 'paid')
        .is('oss_country', null)
        .gte('issue_date', issuedFrom)
        .lte('due_date', dueTo)
        .limit(2000),
      supabase
        .from('ksef_imported_invoices')
        .select('id, invoice_number, ksef_number, issue_date, due_date, seller_nip, seller_name, net_amount, vat_amount, gross_amount, payment_status, vat_deduction, currency')
        .eq('company_id', companyId!)
        .eq('subject_type', 'Subject2')
        .eq('booking_type', 'cost')
        .neq('payment_status', 'paid')
        .gte('issue_date', issuedFrom)
        .lte('due_date', dueTo)
        .limit(2000),
    ])
    const sIds = (sales ?? []).map(s => s.id)
    const pIds = (purch ?? []).map(p => p.id)
    const [{ data: sPay }, { data: pPay }] = await Promise.all([
      sIds.length ? supabase.from('sales_invoice_payments').select('invoice_id, amount').in('invoice_id', sIds) : Promise.resolve({ data: [] as { invoice_id: string; amount: number }[] }),
      pIds.length ? supabase.from('purchase_invoice_payments').select('ksef_invoice_id, amount').in('ksef_invoice_id', pIds) : Promise.resolve({ data: [] as { ksef_invoice_id: string; amount: number }[] }),
    ])
    const paidBy = (rows: Record<string, unknown>[] | null, key: string) => {
      const mm = new Map<string, number>()
      for (const r of rows ?? []) mm.set(String(r[key]), (mm.get(String(r[key])) ?? 0) + Math.abs(Number(r.amount) || 0))
      return mm
    }
    const sPaid = paidBy(sPay as Record<string, unknown>[], 'invoice_id')
    const pPaid = paidBy(pPay as Record<string, unknown>[], 'ksef_invoice_id')
    const saleInv: BadDebtInvoice[] = (sales ?? []).map(s => {
      const rate = s.currency && s.currency !== 'PLN' ? Number(s.exchange_rate) || 1 : 1
      return {
        id: s.id,
        number: s.number,
        issue_date: s.issue_date,
        due_date: s.due_date,
        buyer_nip: s.buyer_nip,
        buyer_name: s.buyer_name,
        net: r2(Number(s.net_total) * rate),
        vat: r2(Number(s.vat_total_pln ?? s.vat_total) || 0),
        gross: r2(Number(s.gross_total) * rate),
        paid: r2(sPaid.get(s.id) ?? 0),
      }
    })
    const purchInv: BadDebtInvoice[] = (purch ?? [])
      .filter(p => p.vat_deduction !== '0' && (p.currency ?? 'PLN') === 'PLN')
      .map(p => {
        const share = p.vat_deduction === '50' ? 0.5 : 1
        const net = Number(p.net_amount) || 0
        const vat = Number(p.vat_amount) || 0
        return { id: p.id, number: p.invoice_number || p.ksef_number, issue_date: p.issue_date, due_date: p.due_date, buyer_nip: p.seller_nip, buyer_name: p.seller_name, net, vat: r2(vat * share), gross: Number(p.gross_amount) || r2(net + vat), paid: r2(pPaid.get(p.id) ?? 0) }
      })
    const earlier = sp.get('earlier') === '1'
    return NextResponse.json({
      month: ym,
      quarterly,
      vatPayerPeriod: quarterly ? `${Math.ceil(m / 3)} kw. ${y}` : ym,
      vatUe: ue,
      vat27: { rows: vat27(regs), periodEnd: !quarterly || m % 3 === 0 },
      badDebtsSales: badDebts(saleInv, ym, { includeEarlier: earlier }),
      badDebtsPurchases: badDebts(purchInv, ym, { includeEarlier: earlier }),
    })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
