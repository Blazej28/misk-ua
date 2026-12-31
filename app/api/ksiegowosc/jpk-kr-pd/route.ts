import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import { isMissingTable } from '@/lib/db-missing'
import { synthetic } from '@/lib/gl/chart'
import { accountMarkers, missingSettings } from '@/lib/gl/jpk-kr-pd'
import { JPK_PD_MARKERS, JPK_POZ_MARKERS } from '@/lib/gl/jpk-kr-markers'
import { JPK_SETTING_KEYS as SETTING_KEYS, loadJpkSettings } from '@/lib/gl/jpk-settings-server'
import { generateKrPd, loadAccountsFull } from '@/lib/gl/jpk-files-server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const MISSING_152 = 'Najpierw uruchom skrypt SQL 152-jpk-kr-pd.sql w Supabase.'
/**
 * GET /api/ksiegowosc/jpk-kr-pd?company_id&year — ustawienia, znaczniki kont i braki.
 * GET …&format=xml[&purpose=2] — plik JPK_KR_PD z zaksięgowanych dowodów roku.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const year = Number(sp.get('year'))
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!Number.isInteger(year) || year < 2020 || year > 2100) return apiError(400, 'invalid_year')
  try {
    const [{ ready, saved, settings, subject }, { accounts, markersReady }] = await Promise.all([
      loadJpkSettings(companyId!, year),
      loadAccountsFull(companyId!),
    ])
    // dane z formularza (gdy nie są jeszcze zapisane albo brak tabeli 152) mają pierwszeństwo
    try {
      const fromForm = JSON.parse(sp.get('settings') ?? '{}') as Record<string, unknown>
      for (const k of SETTING_KEYS)
        if (typeof fromForm[k] === 'string' && fromForm[k])
          (settings as unknown as Record<string, string>)[k] = String(fromForm[k]).trim().slice(0, 80)
    } catch {}
    const missing = missingSettings(settings, subject)

    if (sp.get('format') === 'xml') {
      if (missing.length)
        return NextResponse.json({ error: `Uzupełnij dane do JPK_KR_PD: ${missing.join(', ')}.` }, { status: 400 })
      let fromForm: Record<string, unknown> = {}
      try {
        fromForm = JSON.parse(sp.get('settings') ?? '{}')
      } catch {}
      const out = await generateKrPd(companyId!, year, sp.get('purpose') === '2' ? 2 : 1, fromForm)
      return new NextResponse(out.xml, {
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Content-Disposition': `attachment; filename="${out.fileName}"`,
          'Cache-Control': 'no-store',
          'X-Jpk-Warnings': encodeURIComponent(out.warnings.join(' | ')),
          'X-Jpk-Summary': out.summary,
        },
      })
    }

    const byNumber = new Map(accounts.map(a => [a.number, a]))
    const rows = accounts.map(a => {
      const parent = synthetic(a.number) === a.number ? undefined : byNumber.get(synthetic(a.number))
      const m = accountMarkers(a, parent)
      return {
        number: a.number,
        name: a.name,
        jpk_marker: a.jpk_marker ?? null,
        jpk_marker2: a.jpk_marker2 ?? null,
        jpk_pd: a.jpk_pd ?? null,
        poz: m.poz,
        poz2: m.poz2,
        pd: m.pd,
      }
    })
    return NextResponse.json({
      ready: ready && markersReady,
      saved,
      settings,
      subject,
      missing,
      accounts: rows,
      canEdit: isAccountantFor(g.access),
    })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/**
 * POST { company_id, action: 'settings', settings } — kod US i adres w układzie JPK.
 * POST { company_id, action: 'marker', number, jpk_marker, jpk_marker2, jpk_pd } — znaczniki konta (null = domyślne).
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  if (!isAccountantFor(g.access)) return apiError(403, 'books_by_accountant')
  const supabase = createServiceRoleClient()
  const fail = (err: { code?: string; message?: string } | null) => {
    const missing = isMissingTable(err) || /jpk_/.test(safeErrorText(err?.message) ?? '')
    return NextResponse.json(
      { error: missing ? MISSING_152 : safeErrorText(err?.message) || 'Nie udało się' },
      { status: missing ? 409 : 500 },
    )
  }

  if (body.action === 'settings') {
    const s = (body.settings ?? {}) as Record<string, unknown>
    const row: Record<string, unknown> = {
      company_id: companyId,
      updated_by: g.access.user.id,
      updated_at: new Date().toISOString(),
    }
    for (const k of SETTING_KEYS)
      row[k] =
        String(s[k] ?? '')
          .trim()
          .slice(0, 80) || null
    if (row.tax_office_code && !/^\d{4}$/.test(String(row.tax_office_code)))
      return NextResponse.json({ error: 'Kod urzędu skarbowego to 4 cyfry' }, { status: 400 })
    const { error } = await supabase.from('gl_jpk_settings').upsert(row, { onConflict: 'company_id' })
    if (error) return fail(error)
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'marker') {
    const pick = (v: unknown, dict: Record<string, string>) => (v && dict[String(v)] ? String(v) : null)
    const { error } = await supabase
      .from('gl_accounts')
      .update({
        jpk_marker: pick(body.jpk_marker, JPK_POZ_MARKERS),
        jpk_marker2: pick(body.jpk_marker2, JPK_POZ_MARKERS),
        jpk_pd: pick(body.jpk_pd, JPK_PD_MARKERS),
      })
      .eq('company_id', companyId!)
      .eq('number', String(body.number ?? ''))
    if (error) return fail(error)
    return NextResponse.json({ ok: true })
  }

  return apiError(400, 'unknown_action')
}
