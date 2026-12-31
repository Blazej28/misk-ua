import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireUser } from '@/lib/auth/company-access'
import { isDemoRequest } from '@/lib/demo/guard'
import { cleanEventInput, inputWhenLabel, whenLabel } from '@/lib/gcal/core'
import { addEvent, calendarErrorText, conflictsFor, getConnection, LOCALE, TZ } from '@/lib/gcal/store'
import { GT } from '@/lib/gcal/texts'

export const dynamic = 'force-dynamic'

const noStore = { headers: { 'Cache-Control': 'no-store' } }

/**
 * POST /api/kalendarz-google/events { title, date, start, end, allDay, location, description, check? }
 * Dodaje spotkanie do Kalendarza Google zalogowanej osoby. check=true – tylko sprawdza, co już jest w tym czasie.
 * Woła to okno „Dodaj do kalendarza” (Poczta, ekran integracji) i przycisk potwierdzenia MiSKI.
 */
export async function POST(request: NextRequest) {
  const g = await requireUser()
  if (g.error) return g.error
  if (g.user.previewBy) return jsonError(403, GT.errPreview)
  if (await isDemoRequest()) return jsonError(403, GT.errDemo)
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const r = cleanEventInput({
    title: body.title,
    date: body.date,
    start: body.start,
    end: body.end,
    endDate: body.endDate,
    allDay: body.allDay,
    location: body.location,
    description: body.description,
  })
  if (!r.ok) return jsonError(400, r.error === 'endBeforeStart' ? GT.errEndBeforeStart : GT.errInput)
  const c = await getConnection(g.user.id)
  if (!c)
    return NextResponse.json(
      { success: false, error: GT.fConnectFirst, code: 'not_connected' },
      { status: 409, ...noStore },
    )
  try {
    if (body.check === true) {
      const conflicts = await conflictsFor(c, r.event)
      return NextResponse.json(
        { ok: true, conflicts: conflicts.map(e => `${e.summary || '—'} (${whenLabel(e, TZ, LOCALE, GT.allDay)})`) },
        noStore,
      )
    }
    const ev = await addEvent(c, r.event)
    return NextResponse.json(
      {
        ok: true,
        id: ev.id ?? null,
        link: ev.htmlLink ?? null,
        when: inputWhenLabel(r.event, TZ, LOCALE, GT.allDay),
        title: r.event.title,
      },
      noStore,
    )
  } catch (e) {
    const t = calendarErrorText(e)
    return NextResponse.json({ success: false, error: t.error, code: t.code }, { status: t.status, ...noStore })
  }
}
