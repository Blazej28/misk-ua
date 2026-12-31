import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import { synthetic } from '@/lib/gl/chart'
import { loadAccounts, loadLines } from '@/lib/gl/ledger'
import { aging, partySummaries, settlementItems } from '@/lib/gl/settlements'
import { companyAccounts } from '@/lib/bank/own-accounts'
import { parseFaXml } from '@/lib/ksef/fa-xml'
import { loadPaidAccounts } from '@/lib/bank/account-change'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { todayInCountry } from '@/lib/today'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const isDate = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ''))

/**
 * GET /api/rozrachunki?company_id&date=YYYY-MM-DD[&buffer=1][&all=1]
 * Pozycje rozrachunkowe z kont rozrachunkowych pełnej księgowości, wiekowanie, salda kontrahentów,
 * dane firmy (do potwierdzeń sald, wezwań, not) i rachunki do paczki przelewów.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const date = isDate(sp.get('date')) ? sp.get('date')! : todayInCountry()
  const year = Number(date.slice(0, 4))
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { accounts, ready } = await loadAccounts(companyId!)
  if (!ready) return NextResponse.json({ ready: false })
  try {
    const settlementAcc = new Set(accounts.filter(a => a.settlement).map(a => a.number))
    const isSettlement = (n: string) => settlementAcc.has(n) || settlementAcc.has(synthetic(n))
    const lines = (await loadLines(companyId!, year, { includeBuffer: sp.get('buffer') === '1', to: date })).filter(l =>
      isSettlement(l.account_number),
    )
    const all = settlementItems(lines, date, { all: true })
    const items = sp.get('all') === '1' ? all : all.filter(i => i.remaining > 0.004)
    const open = all.filter(i => i.remaining > 0.004)

    const [{ data: company }, own] = await Promise.all([
      supabase.from('companies').select('name, nip, address, city, postal_code').eq('id', companyId!).maybeSingle(),
      companyAccounts(supabase, companyId!).catch(() => []),
    ])

    // rachunki dostawców z faktur KSeF (Platnosc/RachunekBankowy) dla otwartych zobowiązań
    const payables = open.filter(i => i.direction === -1 && i.doc && i.nip).slice(0, 300)
    const supplierAccounts: Record<string, string> = {}
    // numery KSeF faktur zakupu: od 1.01.2027 tytuł przelewu za fakturę z KSeF ma zawierać jej numer (art. 108g VAT)
    const supplierKsef: Record<string, string> = {}
    if (payables.length) {
      const nips = [...new Set(payables.map(p => p.nip!))]
      const { data: ksef } = await supabase
        .from('ksef_imported_invoices')
        .select('invoice_number, seller_nip, ksef_number, xml_content')
        .eq('company_id', companyId!)
        .in('seller_nip', nips)
        .in(
          'invoice_number',
          payables.map(p => p.doc),
        )
        .limit(300)
      for (const k of ksef ?? []) {
        if (k.ksef_number) supplierKsef[`${k.seller_nip}|${k.invoice_number}`] = String(k.ksef_number)
        if (!k.xml_content) continue
        try {
          const acc = parseFaXml(k.xml_content).payment?.accounts?.find(a => a.number)?.number
          if (acc) supplierAccounts[`${k.seller_nip}|${k.invoice_number}`] = acc.replace(/\s/g, '')
        } catch {
          /* pomijamy nieczytelne XML */
        }
      }
    }
    // ochrona przed podmianą rachunku: rachunki, na które już płaciliśmy dostawcom z otwartych zobowiązań
    // (porównanie na ekranie, bo księgowa może poprawić rachunek ręcznie)
    const supplierPaidAccounts = await loadPaidAccounts(supabase, companyId!, [...new Set(payables.map(p => p.nip!))])

    return NextResponse.json({
      ready: true,
      canEdit: isAccountantFor(g.access),
      date,
      items,
      aging: aging(open),
      parties: partySummaries(open),
      company,
      ownAccounts: (own ?? [])
        .filter((a: { status?: string; kind?: string }) => a.status !== 'rejected' && a.kind !== 'vat')
        .map((a: { account_number: string; name: string | null; is_default: boolean }) => ({
          number: a.account_number,
          name: a.name,
          isDefault: a.is_default,
        })),
      supplierAccounts,
      supplierKsef,
      supplierPaidAccounts,
      // rozliczone należności zapłacone po terminie — do not odsetkowych
      paidLate: all.filter(
        i => i.remaining <= 0.004 && i.direction === 1 && i.dueDate && i.payments.some(p => p.date > i.dueDate!),
      ),
    })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
