import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireUser } from '@/lib/auth/company-access'
import { eventRange, localParts } from '@/lib/gcal/core'
import { calendarErrorText, eventsBetween, getConnection, TZ } from '@/lib/gcal/store'
import { GT } from '@/lib/gcal/texts'
import { busyMinutes, freeSlots } from '@/lib/mail/compose-core'

export const dynamic = 'force-dynamic'

const noStore = { headers: { 'Cache-Control': 'no-store' } }
const dayPlus = (days: number) => localParts(new Date(Date.now() + days * 86400000), TZ).date

/**
 * GET /api/kalendarz-google/wolne?minutes=60 — wolne okienka z Kalendarza Google zalogowanej osoby
 * (najbliższe dni robocze, 9:00–17:00). Woła to przycisk „Wstaw wolne terminy” w oknie „Nowa wiadomość” (Poczta).
 */
export async function GET(request: NextRequest) {
  const g = await requireUser()
  if (g.error) return g.error
  if (g.user.previewBy) return jsonError(403, GT.errPreview)
  const c = await getConnection(g.user.id).catch(() => null)
  if (!c) return NextResponse.json({ connected: false, slots: [] }, noStore)
  const m = Number(request.nextUrl.searchParams.get('minutes'))
  const minutes = [30, 45, 60, 90, 120].includes(m) ? m : 60
  const days = Array.from({ length: 10 }, (_, i) => dayPlus(i))
  try {
    const list = await eventsBetween(c, days[0], days[days.length - 1])
    const ranges = list.flatMap(e => {
      // „transparent” = wydarzenie oznaczone jako „wolny”; całodniowe (urodziny, święta) nie blokują godzin
      if ((e as { transparency?: string }).transparency === 'transparent') return []
      const r = eventRange(e, TZ)
      if (!r || r.allDay) return []
      const s = localParts(r.start, TZ)
      const en = localParts(r.end, TZ)
      return [{ date: s.date, start: s.time, endDate: en.date, end: en.time }]
    })
    const now = localParts(new Date(), TZ)
    const nowMin = Number(now.time.slice(0, 2)) * 60 + Number(now.time.slice(3, 5))
    const slots = freeSlots(days, busyMinutes(ranges), { minutes, notBefore: nowMin + 60 })
    return NextResponse.json({ connected: true, slots, minutes }, noStore)
  } catch (e) {
    const t = calendarErrorText(e)
    return NextResponse.json({ connected: true, slots: [], error: t.error }, { status: t.status, ...noStore })
  }
}
