import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { loadAccounts, loadLines, statements } from '@/lib/gl/ledger'
import { buildESprawozdanie, DEFAULT_INTRO, missingEsf, type EsfIntro } from '@/lib/gl/e-sprawozdanie'
import { JPK_SETTING_KEYS, loadJpkSettings } from '@/lib/gl/jpk-settings-server'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const isDate = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ''))

/**
 * GET /api/ksiegowosc/e-sprawozdanie?company_id&year — braki danych i domyślne teksty wprowadzenia.
 * GET …&format=xml&opts={intro, notes, settings, preparedAt} — plik e-Sprawozdania SFJMAZ(2) jednostki małej.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const year = Number(sp.get('year'))
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!Number.isInteger(year) || year < 2020 || year > 2100) return NextResponse.json({ error: 'Nieprawidłowy rok' }, { status: 400 })
  try {
    const { settings, subject } = await loadJpkSettings(companyId!, year)
    let opts: { intro?: Partial<EsfIntro>; notes?: { title?: string; text: string }[]; settings?: Record<string, unknown>; preparedAt?: string } = {}
    try {
      opts = JSON.parse(sp.get('opts') ?? '{}')
    } catch {}
    for (const k of JPK_SETTING_KEYS) if (typeof opts.settings?.[k] === 'string' && opts.settings[k]) (settings as unknown as Record<string, string>)[k] = String(opts.settings[k]).trim().slice(0, 80)
    const missing = missingEsf({ subject, address: settings })

    if (sp.get('format') !== 'xml') return NextResponse.json({ missing, settings, subject, intro: DEFAULT_INTRO })
    if (missing.length) return NextResponse.json({ error: `Uzupełnij dane do e-Sprawozdania: ${missing.join(', ')}.` }, { status: 400 })

    const { accounts, ready } = await loadAccounts(companyId!)
    if (!ready) return NextResponse.json({ error: 'Najpierw uruchom skrypt SQL 044-pelna-ksiegowosc.sql.' }, { status: 409 })
    const supabase = createServiceRoleClient()
    const [lines, prevLines, { data: fy }] = await Promise.all([
      loadLines(companyId!, year),
      loadLines(companyId!, year - 1),
      supabase.from('gl_fiscal_years').select('start_date, end_date').eq('company_id', companyId!).eq('year', year).maybeSingle(),
    ])
    if (!lines.length) return NextResponse.json({ error: `Brak zaksięgowanych dowodów w roku ${year}.` }, { status: 400 })
    const from = fy?.start_date ?? `${year}-01-01`
    const to = fy?.end_date ?? `${year}-12-31`
    const noZam = (ls: typeof lines) => ls.filter(l => l.journal !== 'ZAM')
    const intro: EsfIntro = { ...DEFAULT_INTRO, ...(opts.intro ?? {}) }
    intro.employment = Number(intro.employment) || 0
    const out = buildESprawozdanie({
      subject,
      address: settings,
      from,
      to,
      preparedAt: isDate(opts.preparedAt) ? opts.preparedAt! : new Date().toISOString().slice(0, 10),
      current: statements(noZam(lines), accounts, to),
      previous: prevLines.length ? statements(noZam(prevLines), accounts, `${year - 1}-12-31`) : null,
      intro,
      notes: (opts.notes ?? []).filter(n => n && typeof n.text === 'string').slice(0, 50),
    })
    const nip = subject.nip.replace(/\D/g, '')
    return new NextResponse(out.xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Disposition': `attachment; filename="e-Sprawozdanie-${nip}-${year}.xml"`,
        'Cache-Control': 'no-store',
        'X-Esf-Warnings': encodeURIComponent(out.warnings.join(' | ')),
      },
    })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
