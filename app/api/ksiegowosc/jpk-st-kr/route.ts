import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import { isMissingTable } from '@/lib/db-missing'
import { generateKrPd, generateStKr, jpkContext } from '@/lib/gl/jpk-files-server'
import { jpkDeadline } from '@/lib/gl/jpk-deadline'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const MISSING_188 =
  'Wysyłka plików ksiąg do MF zacznie działać po uruchomieniu skryptu SQL 188-amortyzacja-bilansowa.sql.'

/**
 * GET /api/ksiegowosc/jpk-st-kr?company_id&year — podgląd ewidencji do JPK_ST_KR, ostrzeżenia, termin, pliki przygotowane do wysyłki.
 * GET …&format=xml[&purpose=2] — plik JPK_ST_KR.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const year = Number(sp.get('year'))
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!Number.isInteger(year) || year < 2020 || year > 2100) return apiError(400, 'invalid_year')
  const purpose = sp.get('purpose') === '2' ? 2 : 1
  try {
    if (sp.get('format') === 'xml') {
      const out = await generateStKr(companyId!, year, purpose)
      return new NextResponse(out.xml, {
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Content-Disposition': `attachment; filename="${out.fileName}"`,
          'Cache-Control': 'no-store',
          'X-Jpk-Warnings': encodeURIComponent(out.warnings.join(' | ')),
        },
      })
    }
    const ctx = await jpkContext(companyId!, year)
    let preview: Awaited<ReturnType<typeof generateStKr>> | null = null
    let previewError: string | null = null
    try {
      preview = ctx.missing.length ? null : await generateStKr(companyId!, year, 1)
    } catch (e) {
      previewError = safeErrorText((e as Error).message)
    }
    const { data: files, error } = await createServiceRoleClient()
      .from('gl_jpk_files')
      .select('id, kind, year, purpose, file_name, warnings, created_at')
      .eq('company_id', companyId!)
      .eq('year', year)
      .order('created_at', { ascending: false })
    return NextResponse.json({
      missing: ctx.missing,
      rows: preview?.rows ?? [],
      warnings: preview?.warnings ?? [],
      previewError,
      deadline: jpkDeadline(year, ctx.fiscalTo),
      filesReady: !isMissingTable(error),
      files: error ? [] : (files ?? []),
      canEdit: isAccountantFor(g.access),
    })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/** POST { company_id, action: 'prepare', kind: 'kr_pd'|'st_kr', year, purpose } — zapisuje plik do wysyłki do MF. */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  if (!isAccountantFor(g.access))
    return NextResponse.json({ error: 'Pliki ksiąg przygotowuje księgowa' }, { status: 403 })
  if (body.action !== 'prepare') return apiError(400, 'unknown_action')
  const year = Number(body.year)
  const kind = body.kind === 'st_kr' ? 'st_kr' : 'kr_pd'
  const purpose = body.purpose === 2 ? 2 : 1
  if (!Number.isInteger(year)) return apiError(400, 'invalid_year')
  try {
    const out =
      kind === 'st_kr' ? await generateStKr(companyId!, year, purpose) : await generateKrPd(companyId!, year, purpose)
    const { data, error } = await createServiceRoleClient()
      .from('gl_jpk_files')
      .insert({
        company_id: companyId,
        kind,
        year,
        purpose,
        file_name: out.fileName,
        xml: out.xml,
        warnings: out.warnings,
        created_by: g.access.user.id,
      })
      .select('id')
      .single()
    if (error)
      return NextResponse.json(
        { error: isMissingTable(error) ? MISSING_188 : safeErrorText(error.message) },
        { status: isMissingTable(error) ? 409 : 500 },
      )
    return NextResponse.json({ ok: true, id: data.id, fileName: out.fileName, warnings: out.warnings })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: 400 })
  }
}
