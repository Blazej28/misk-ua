import { NextRequest, NextResponse } from 'next/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import {
  analyzeCompany,
  lastCheck,
  lastSummary,
  listDismissed,
  runNumberingCheck,
  setDismissed,
} from '@/lib/invoicing/numbering-check-server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * GET /api/invoicing/numbering-check?company_id=… — bieżący wynik kontroli numeracji faktur sprzedaży (bez zapisu).
 * &summary=1 — tylko liczby z ostatniej zapisanej kontroli (karta na liście faktur, bez liczenia od nowa).
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  if (request.nextUrl.searchParams.get('summary') === '1')
    return NextResponse.json({ summary: await lastSummary(companyId!) })
  try {
    const [result, last, dismissed] = await Promise.all([
      analyzeCompany(companyId!),
      lastCheck(companyId!),
      listDismissed(companyId!),
    ])
    return NextResponse.json({ result, last, dismissed })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/** POST { company_id } — „Sprawdź teraz”: kontrola z zapisem w historii (bez powiadomień). */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId = typeof body?.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, undefined, undefined, undefined, true) // zapis: bez „Tylko podgląd” (L6)
  if (g.error) return g.error
  try {
    const result = await runNumberingCheck({
      companyId: companyId!,
      trigger: 'manual',
      actorId: g.user.id,
      notify: false,
    })
    return NextResponse.json({ result, last: { checked_at: result.checked_at, trigger: 'manual' } })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/** PATCH { company_id, key, dismissed, note? } — oznaczenie luki/duplikatu jako wyjaśnionej albo przywrócenie. */
export async function PATCH(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId = typeof body?.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  const key = typeof body?.key === 'string' ? body.key.slice(0, 300) : ''
  if (!/^(gap|dup|possible)\|/.test(key)) return NextResponse.json({ error: 'Неправильна позиція' }, { status: 400 })
  try {
    await setDismissed({
      companyId: companyId!,
      key,
      dismissed: body.dismissed !== false,
      note: typeof body.note === 'string' ? body.note : null,
      userId: g.user.id,
    })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
