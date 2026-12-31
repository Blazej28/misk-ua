import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { canSeeBankBalance, guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { txHiddenFromAccountant } from '@/lib/bank/accountant-visibility'
import { buildMt940, openingFromBankBalance, type Mt940Tx } from '@/lib/bank/mt940-export'
import { toCp1250 } from '@/lib/bank/elixir'
import { buildStatementPdf, buildStatementText } from '@/lib/bank/statement-export'
import fs from 'node:fs/promises'
import path from 'node:path'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const DATE = /^\d{4}-\d{2}-\d{2}$/
let fonts: { regular: Uint8Array; bold: Uint8Array } | null = null
async function pdfFonts() {
  if (fonts) return fonts
  const dir = path.join(process.cwd(), 'lib/hr/contracts/fonts')
  const [regular, bold] = await Promise.all([
    fs.readFile(path.join(dir, 'LiberationSans-Regular.ttf')),
    fs.readFile(path.join(dir, 'LiberationSans-Bold.ttf')),
  ])
  fonts = { regular, bold }
  return fonts
}

const COLS = 'booking_date, amount, currency, counterparty_name, counterparty_account, title, bank_ref'

/**
 * GET /api/invoicing/bank/mt940?company_id&bank_account_id&from=RRRR-MM-DD&to=RRRR-MM-DD[&info=1]
 * Plik MT940 (Windows-1250) z operacji rachunku zapisanych w MiSK: z połączenia z bankiem i z wgranych wyciągów.
 * Dla każdego, kto widzi Wyciągi bankowe firmy (także księgowa), bez pobierania czegokolwiek z banku przez właściciela.
 * Saldo otwarcia liczymy wstecz od ostatniego salda z połączenia z bankiem; bez połączenia albo bez uprawnienia
 * „Stan konta” (bank_balance) saldo w pliku = 0,00.
 * info=1: zamiast pliku JSON z liczbą operacji i saldami (podgląd w oknie „Pobierz wyciąg”, przycisk „Wyciąg MT940 / PDF / TXT”).
 * format=mt940 (domyślnie) | pdf | txt: ten sam wyciąg jako PDF albo zwykły tekst (UTF-8) do przeczytania i akt;
 * bez znanego salda PDF/TXT pomijają salda (zamiast 0,00).
 */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams
  const companyId = p.get('company_id')
  const g = await guardCompany(companyId, undefined, 'bank')
  if (g.error) return g.error
  const accountId = p.get('bank_account_id')
  const from = p.get('from') ?? ''
  const to = p.get('to') ?? ''
  if (!accountId || !/^[0-9a-f-]{36}$/i.test(accountId))
    return NextResponse.json({ error: 'Wybierz rachunek' }, { status: 400 })
  if (!DATE.test(from) || !DATE.test(to) || from > to) return NextResponse.json({ error: 'Zły okres' }, { status: 400 })

  const db = createServiceRoleClient()
  const { data: acc, error: accErr } = await db
    .from('company_bank_accounts')
    .select('id, account_number, currency, name, bank_name')
    .eq('id', accountId)
    .eq('company_id', companyId!)
    .maybeSingle()
  if (accErr) return dbError(accErr.message)
  if (!acc || (await txHiddenFromAccountant(companyId!, g.access, acc.id)))
    return NextResponse.json({ error: 'Nie znaleziono rachunku firmy' }, { status: 404 })

  // Operacje rachunku od początku okresu (dalsze potrzebne do salda wstecz od salda z banku)
  const all: Mt940Tx[] = []
  for (let page = 0; page < 50; page++) {
    const { data, error } = await db
      .from('bank_transactions')
      .select(COLS)
      .eq('company_id', companyId!)
      .eq('bank_account_id', accountId)
      .gte('booking_date', from)
      .order('booking_date', { ascending: true })
      .order('id', { ascending: true })
      .range(page * 1000, page * 1000 + 999)
    if (error) return dbError(error.message)
    all.push(...((data ?? []) as Mt940Tx[]).map(t => ({ ...t, amount: Number(t.amount) })))
    if ((data ?? []).length < 1000) break
  }
  const inPeriod = all.filter(t => t.booking_date <= to)

  // Ostatnie saldo z połączenia z bankiem (Enable Banking); bez uprawnienia „Stan konta” plik ma salda 0,00
  const seeBalance = await canSeeBankBalance(companyId)
  const { data: bal } = !seeBalance
    ? { data: null }
    : await db
        .from('bank_connection_accounts')
        .select('balance_amount, balance_at')
        .eq('company_id', companyId!)
        .eq('bank_account_id', accountId)
        .not('balance_amount', 'is', null)
        .order('balance_at', { ascending: false, nullsFirst: false })
        .limit(1)
        .maybeSingle()
  const balanceDay = bal?.balance_at ? String(bal.balance_at).slice(0, 10) : null
  const opening =
    bal && balanceDay
      ? openingFromBankBalance(
          Number(bal.balance_amount),
          all.filter(t => t.booking_date <= balanceDay),
        )
      : null
  const closing = Math.round(((opening ?? 0) + inPeriod.reduce((s, t) => s + t.amount, 0)) * 100) / 100

  if (p.get('info') === '1') {
    return NextResponse.json({
      count: inPeriod.length,
      opening: opening ?? 0,
      closing,
      balance_source: !seeBalance ? 'hidden' : opening == null ? 'none' : 'bank',
      balance_at: balanceDay,
      first: inPeriod[0]?.booking_date ?? null,
      last: inPeriod[inPeriod.length - 1]?.booking_date ?? null,
    })
  }

  const digits = String(acc.account_number ?? '').replace(/\D/g, '')
  const base = `wyciag-${digits.slice(-4) || 'rachunek'}-${from}-${to}`
  const format = p.get('format') ?? 'mt940'
  if (format === 'pdf' || format === 'txt') {
    const { data: company } = await db.from('companies').select('name, nip').eq('id', companyId!).maybeSingle()
    const input = {
      company: { name: company?.name ?? null, nip: company?.nip ?? null },
      account: acc.account_number,
      accountName: acc.name,
      bankName: acc.bank_name,
      currency: (acc.currency || 'UAH').toUpperCase(),
      from,
      to,
      opening,
      transactions: inPeriod,
    }
    if (format === 'txt') {
      return new NextResponse('\uFEFF' + buildStatementText(input), {
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `attachment; filename="${base}.txt"`,
          'Cache-Control': 'no-store',
        },
      })
    }
    const pdf = await buildStatementPdf(input, await pdfFonts())
    return new NextResponse(Buffer.from(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${base}.pdf"`,
        'Cache-Control': 'no-store',
      },
    })
  }
  if (format !== 'mt940') return NextResponse.json({ error: 'Nieznany format pliku' }, { status: 400 })

  const text = buildMt940({
    account: acc.account_number,
    currency: (acc.currency || 'UAH').toUpperCase(),
    from,
    to,
    opening: opening ?? 0,
    transactions: inPeriod,
    number: Number(from.slice(5, 7)),
  })
  const name = `${base}.sta`
  return new NextResponse(Buffer.from(toCp1250(text)), {
    headers: {
      'Content-Type': 'text/plain; charset=windows-1250',
      'Content-Disposition': `attachment; filename="${name}"`,
      'Cache-Control': 'no-store',
    },
  })
}
