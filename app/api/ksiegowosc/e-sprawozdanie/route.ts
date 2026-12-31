import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { glClient } from '@/lib/gl/db'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import { isMissingTable } from '@/lib/db-missing'
import { loadAccounts, loadLines, statements } from '@/lib/gl/ledger'
import { buildESprawozdanie, DEFAULT_INTRO, DEFAULT_INTRO_MIKRO, missingEsf } from '@/lib/gl/e-sprawozdanie'
import { loadJpkSettings } from '@/lib/gl/jpk-settings-server'
import { loadStatementData } from '@/lib/gl/statement-server'
import { cleanPrevious, pickPrevious } from '@/lib/gl/previous-year'
import { assetMovements, buildNotes, cleanStatement, noteConflicts, unanswered } from '@/lib/gl/statement-notes'
import { cleanKrs } from '@/lib/gl/krs-package'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { todayInCountry } from '@/lib/today'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const validYear = (y: number) => Number.isInteger(y) && y >= 2020 && y <= 2100

/**
 * GET /api/ksiegowosc/e-sprawozdanie?company_id&year — zapisane dane sprawozdania, kwoty z ksiąg i braki.
 * GET …&format=xml — plik e-Sprawozdania z zapisanych danych:
 *   jednostka mikro → SFJMIZ(2), mała → SFJMAZ(2).
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const year = Number(sp.get('year'))
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!validYear(year)) return apiError(400, 'invalid_year')
  try {
    const supabase = createServiceRoleClient()
    const [{ settings, subject }, saved, { accounts, ready }, lines, prevLines, { data: fy }] = await Promise.all([
      loadJpkSettings(companyId!, year),
      loadStatementData(companyId!, year),
      loadAccounts(companyId!),
      loadLines(companyId!, year),
      loadLines(companyId!, year - 1),
      supabase
        .from('gl_fiscal_years')
        .select('start_date, end_date')
        .eq('company_id', companyId!)
        .eq('year', year)
        .maybeSingle(),
    ])
    const missing = missingEsf({ subject, address: settings })
    const from = fy?.start_date ?? `${year}-01-01`
    const to = fy?.end_date ?? `${year}-12-31`
    // dekret ZAM pomijamy: RZiS pokazuje obroty roku, a wynik i tak trafia do pasywów A.VI
    const noZam = (ls: typeof lines) => ls.filter(l => l.journal !== 'ZAM')
    const current = statements(noZam(lines), accounts, to)
    const ledgerPrevious = prevLines.length ? statements(noZam(prevLines), accounts, `${year - 1}-12-31`) : null

    if (sp.get('format') !== 'xml') {
      const opening = lines.filter(l => l.journal === 'BO')
      return NextResponse.json({
        ready: ready && saved.ready,
        canEdit: isAccountantFor(g.access),
        missing,
        subject,
        from,
        to,
        intro: DEFAULT_INTRO,
        introMikro: DEFAULT_INTRO_MIKRO,
        saved: { statement: saved.statement, previous: saved.previous, krs: saved.krs },
        hasEntries: lines.length > 0,
        current,
        ledgerPrevious,
        opening: opening.length
          ? Object.fromEntries(statements(opening, accounts, to).balance.map(b => [b.key, b.value]))
          : null,
        assetsText: assetMovements(lines),
      })
    }

    const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })
    if (missing.length) return bad(`Uzupełnij dane do e-Sprawozdania: ${missing.join(', ')}.`)
    if (!ready) return bad('Najpierw uruchom skrypt SQL 044-pelna-ksiegowosc.sql.', 409)
    if (!lines.length) return bad(`Brak zaksięgowanych dowodów w roku ${year}.`)
    const form = saved.statement
    if (!form) return bad('Najpierw zapisz dane sprawozdania w zakładce „e-Sprawozdanie”.')
    const open = unanswered(form.unit, form.answers)
    if (open.length)
      return bad(`Informacja dodatkowa: brak odpowiedzi (${open.length}): ${open.map(q => q.title).join(', ')}.`)
    const out = buildESprawozdanie({
      subject,
      address: settings,
      from,
      to,
      preparedAt: form.preparedAt ?? todayInCountry(),
      current,
      previous: pickPrevious(saved.previous, ledgerPrevious),
      firstYear: saved.previous?.source === 'none',
      intro: form.intro,
      unit: form.unit,
      notes: buildNotes(form.unit, form.answers, form.intro.employment, form.extra),
    })
    const warnings = [...out.warnings, ...noteConflicts(form.unit, form.answers, current)]
    const nip = subject.nip.replace(/\D/g, '')
    return new NextResponse(out.xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Disposition': `attachment; filename="e-Sprawozdanie-${form.unit === 'mikro' ? 'mikro-' : ''}${nip}-${year}.xml"`,
        'Cache-Control': 'no-store',
        'X-Esf-Warnings': encodeURIComponent(warnings.join(' | ')),
      },
    })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/** POST { company_id, year, section: 'statement' | 'previous' | 'krs', data } — zapis jednej części danych sprawozdania. */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  if (!isAccountantFor(g.access)) return apiError(403, 'books_by_accountant')
  const year = Number(body.year)
  if (!validYear(year)) return apiError(400, 'invalid_year')
  const clean = { statement: cleanStatement, previous: cleanPrevious, krs: cleanKrs }
  const section = body.section as keyof typeof clean
  if (!Object.hasOwn(clean, section)) return apiError(400, 'unknown_action')
  // zapisujemy tylko jedną kolumnę, żeby zapis z jednej karty nie cofnął zmian z drugiej
  const { error } = await glClient(g.access.user.id, `sprawozdanie:${section}`)
    .from('gl_statement_data')
    .upsert(
      {
        company_id: companyId,
        year,
        [section]: clean[section](body.data),
        updated_by: g.access.user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'company_id,year' },
    )
  if (error)
    return isMissingTable(error)
      ? NextResponse.json({ error: 'Zapis będzie możliwy po aktualizacji bazy (migracja 511).' }, { status: 409 })
      : NextResponse.json({ error: safeErrorText(error.message) || 'Nie udało się zapisać' }, { status: 500 })
  return NextResponse.json({ ok: true })
}
