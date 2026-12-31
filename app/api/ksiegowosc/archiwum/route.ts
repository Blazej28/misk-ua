import { apiError } from '@/lib/http/api-errors'
import { createHash } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { strToU8, zipSync } from 'fflate'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { logDataExport } from '@/lib/access-history'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { loadAssets } from '@/lib/assets/server'
import { accountingPolicyHtml } from '@/lib/gl/documentation'
import { csv, entriesCsv } from '@/lib/gl/export-formats'
import { loadEntries } from '@/lib/gl/entries-server'
import { generateKrPd, generateStKr, jpkContext, loadAccountsFull } from '@/lib/gl/jpk-files-server'
import { loadAccounts, loadLines, turnover } from '@/lib/gl/ledger'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const pl = (n: number) => (Math.round(n * 100) / 100).toFixed(2).replace('.', ',')

async function policy(companyId: string, year: number, sp: URLSearchParams) {
  const supabase = createServiceRoleClient()
  const [{ data: company }, { data: fy }, { accounts }, { assets }] = await Promise.all([
    supabase.from('companies').select('name, nip, krs, regon').eq('id', companyId).maybeSingle(),
    supabase
      .from('gl_fiscal_years')
      .select('start_date, end_date')
      .eq('company_id', companyId)
      .eq('year', year)
      .maybeSingle(),
    loadAccountsFull(companyId),
    loadAssets(companyId).catch(() => ({ assets: [] })),
  ])
  return accountingPolicyHtml({
    company: { name: company?.name ?? '', nip: company?.nip, krs: company?.krs, regon: company?.regon },
    year,
    fiscalFrom: fy?.start_date ?? `${year}-01-01`,
    fiscalTo: fy?.end_date ?? `${year}-12-31`,
    accounts,
    assets,
    manager: sp.get('manager')?.slice(0, 120) || null,
    effectiveFrom: sp.get('effective')?.slice(0, 40) || null,
    valuation: sp.get('valuation')?.slice(0, 4000) || null,
    appVersion: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
  })
}

/**
 * GET /api/ksiegowosc/archiwum?company_id&year&format=doc — zasady (polityka) rachunkowości z opisem systemu (HTML do druku).
 * GET …&format=zip — archiwum roku: dziennik, ZOiS, plan kont, zestawienia z zamknięć, JPK_KR_PD, JPK_ST_KR,
 *   historia zmian, dokumentacja i plik sum kontrolnych SHA-256 każdego pliku (art. 71–74 UoR).
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const year = Number(sp.get('year'))
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return apiError(400, 'invalid_year')
  try {
    const doc = await policy(companyId!, year, sp)
    if (sp.get('format') !== 'zip')
      return new NextResponse(doc, {
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      })

    const supabase = createServiceRoleClient()
    const ctx = await jpkContext(companyId!, year)
    const from = ctx.fiscalFrom ?? `${year}-01-01`
    const to = ctx.fiscalTo ?? `${year}-12-31`
    const [entries, { accounts }, lines, { data: snaps }, { data: audit }, { data: fys }] = await Promise.all([
      loadEntries(companyId!, year),
      loadAccounts(companyId!),
      loadLines(companyId!, year),
      supabase
        .from('gl_period_snapshots')
        .select('period, rows, totals, checks, created_by, created_at')
        .eq('company_id', companyId!)
        .like('period', `${year}-%`)
        .order('created_at'),
      allRows(
        supabase
          .from('gl_audit_log')
          .select('created_at, table_name, op, actor, action, row_key, old_data, new_data')
          .eq('company_id', companyId!)
          .gte('created_at', `${year}-01-01`)
          .order('created_at'),
      ),
      supabase
        .from('gl_fiscal_years')
        .select('status, closed_at')
        .eq('company_id', companyId!)
        .eq('year', year)
        .maybeSingle()
        .then(r => ({ data: r.data ? [r.data] : [] })),
    ])
    const files: Record<string, string> = {}
    const notes: string[] = []
    files['01-zasady-rachunkowosci-i-opis-systemu.html'] = doc
    files['02-dziennik.csv'] = entriesCsv(entries)
    const zois = turnover(lines as Parameters<typeof turnover>[0], accounts, from, to, 'analytic')
    files['03-zestawienie-obrotow-i-sald.csv'] = csv([
      ['Konto', 'Nazwa', 'BO Wn', 'BO Ma', 'Obroty Wn', 'Obroty Ma', 'Saldo Wn', 'Saldo Ma'],
      ...zois.map(r => [
        r.number,
        r.name,
        pl(r.boWn),
        pl(r.boMa),
        pl(r.cumWn),
        pl(r.cumMa),
        pl(r.saldoWn),
        pl(r.saldoMa),
      ]),
    ])
    files['04-plan-kont.csv'] = csv([
      ['Konto', 'Nazwa', 'Rodzaj', 'Bilans', 'RZiS', 'Rozrachunkowe'],
      ...accounts.map(a => [
        a.number,
        a.name,
        a.type,
        a.bs_position ?? '',
        a.pl_position ?? '',
        a.settlement ? 'tak' : '',
      ]),
    ])
    for (const s of snaps ?? [])
      files[`05-zamkniecia-miesiecy/${s.period}-${String(s.created_at).slice(0, 19).replace(/[:T]/g, '-')}.json`] =
        JSON.stringify(s, null, 1)
    if (!(snaps ?? []).length)
      notes.push('Brak zestawień z zamknięć miesięcy (miesiące nie były zamykane w programie).')
    files['06-historia-zmian.csv'] = csv([
      ['Kiedy', 'Tabela', 'Operacja', 'Kto (id)', 'Czynność', 'Klucz', 'Przed', 'Po'],
      ...(audit ?? []).map(a => [
        a.created_at,
        a.table_name,
        a.op,
        a.actor,
        a.action ?? '',
        a.row_key ?? '',
        a.old_data ? JSON.stringify(a.old_data) : '',
        a.new_data ? JSON.stringify(a.new_data) : '',
      ]),
    ])
    for (const [name, gen] of [
      ['07-JPK_KR_PD', generateKrPd],
      ['08-JPK_ST_KR', generateStKr],
    ] as const) {
      try {
        const f = await gen(companyId!, year, 1)
        files[`${name}-${f.fileName}`] = f.xml
        if (f.warnings.length) notes.push(`${name.slice(3)}: ${f.warnings.join('; ')}`)
      } catch (e) {
        notes.push(`${name.slice(3)} pominięty: ${safeErrorText((e as Error).message)}`)
      }
    }
    const last = [...entries].reverse().find(e => e.entry_no)
    const fy = fys?.[0]
    notes.unshift(
      `Archiwum ksiąg roku ${year} (${from} – ${to}), utworzone ${new Date().toISOString()}.`,
      `Rok w programie: ${fy?.status === 'closed' ? `zamknięty ${String(fy.closed_at ?? '').slice(0, 10)}` : 'OTWARTY – archiwum robocze, po zamknięciu roku pobierz je ponownie'}.`,
      `Zaksięgowanych dowodów: ${entries.length}, ostatnia pozycja dziennika: ${last?.entry_no ?? '—'}.`,
    )
    files['00-informacje.txt'] = notes.join('\r\n') + '\r\n'
    const manifest = Object.entries(files)
      .map(([n, c]) => `${createHash('sha256').update(c, 'utf8').digest('hex')}  ${n}`)
      .join('\r\n')
    files['99-sumy-kontrolne-sha256.txt'] = manifest + '\r\n'
    const zip = zipSync(Object.fromEntries(Object.entries(files).map(([n, c]) => [n, strToU8(c)])), { level: 6 })
    const nip = (ctx.subject.nip ?? '').replace(/\D/g, '')
    await logDataExport(companyId!, g.access.user, `Archiwum ksiąg (ZIP), rok ${year}`, entries.length)
    return new NextResponse(Buffer.from(zip), {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="archiwum-ksiag-${nip || 'firma'}-${year}.zip"`,
        'Cache-Control': 'no-store',
      },
    })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
