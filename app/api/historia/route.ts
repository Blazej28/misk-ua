import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isTeamAdminRole } from '@/lib/team'
import {
  clearHistory,
  companyHistory,
  companyHistoryCsv,
  restoreOps,
  type HistoryFilter,
} from '@/lib/activity-log/server'
import { hiddenHistoryTables } from '@/lib/activity-log/core'
import { AL_T } from '@/lib/activity-log/texts'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

const isOwner = (a: { isSuperAdmin?: boolean; roles?: string[]; role: string | null }) =>
  !!a.isSuperAdmin || (a.roles ?? [a.role]).includes('company_owner')

const csvDate = (iso: string) =>
  new Date(iso).toLocaleString(AL_T.dateLocale, {
    timeZone: AL_T.timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

/**
 * GET /api/historia?company_id=&actor=&q=&action=&area=&from=&to=&before=[&format=csv]
 * — historia działań firmy (Właściciel, Administrator, superadmin); format=csv → plik do Excela.
 */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams
  const companyId = p.get('company_id')
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  if (!g.access.isSuperAdmin && !isTeamAdminRole(g.access.role))
    return NextResponse.json({ error: AL_T.noAccess }, { status: 403 })
  const filter: HistoryFilter = {
    actor: p.get('actor'),
    q: p.get('q'),
    action: p.get('action'),
    area: p.get('area'),
    from: p.get('from'),
    to: p.get('to'),
    beforeId: Number(p.get('before')) || null,
    // Właściciel i superadmin widzą wszystko; Administrator – tylko obszary, do których ma uprawnienie (H-10)
    hiddenTables: g.access.isSuperAdmin || isOwner(g.access) ? [] : hiddenHistoryTables(g.access.permissions),
  }
  try {
    if (p.get('format') === 'csv') {
      const csv = await companyHistoryCsv(companyId!, filter, csvDate)
      return new NextResponse(csv, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="historia-dzialan-${todayInCountry()}.csv"`,
          'Cache-Control': 'no-store',
        },
      })
    }
    const r = await companyHistory(companyId!, filter)
    const owner = isOwner(g.access)
    return NextResponse.json({ ...r, canClear: owner, canRestore: owner })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/**
 * POST /api/historia { company_id, ops: string[] } — „Przywróć”: wycofuje zmianę dowolnej osoby.
 * Tylko Właściciel firmy (albo superadmin). Baza odmawia, gdy rekord zmienił potem ktoś inny.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { company_id?: string; ops?: unknown }
  const g = await requireCompanyAccess(body.company_id, { write: true })
  if (g.error) return g.error
  if (!isOwner(g.access)) return NextResponse.json({ error: AL_T.onlyOwnerRestore }, { status: 403 })
  const ops = Array.isArray(body.ops)
    ? body.ops.filter((x): x is string => typeof x === 'string' && x.length <= 120).slice(0, 200)
    : []
  if (!ops.length) return NextResponse.json({ error: AL_T.noOps }, { status: 400 })
  try {
    const count = await restoreOps(body.company_id!, g.access.previewBy?.id ?? g.access.user.id, ops)
    return NextResponse.json({ ok: true, count })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: 409 })
  }
}

/** DELETE /api/historia { company_id, before: 'RRRR-MM-DD' } — czyści historię sprzed daty. Tylko Właściciel firmy (albo superadmin). */
export async function DELETE(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { company_id?: string; before?: string }
  const g = await requireCompanyAccess(body.company_id, { write: true })
  if (g.error) return g.error
  if (!isOwner(g.access)) return NextResponse.json({ error: AL_T.onlyOwner }, { status: 403 })
  if (!body.before || !/^\d{4}-\d{2}-\d{2}$/.test(body.before))
    return NextResponse.json({ error: AL_T.giveDate }, { status: 400 })
  try {
    // Ślad, kto i kiedy wyczyścił (sam nie do cofnięcia) – zapisuje go ta sama funkcja bazy
    const n = await clearHistory(body.company_id!, `${body.before}T00:00:00Z`, {
      actor: g.access.previewBy?.id ?? g.access.user.id,
      label: AL_T.clearedEntry(body.before),
    })
    return NextResponse.json({ ok: true, count: n })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
