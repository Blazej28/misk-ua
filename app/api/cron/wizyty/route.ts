import { NextRequest, NextResponse } from 'next/server'
import { db, runReminders } from '@/lib/bookings/server'
import { companiesWithModuleDisabled } from '@/lib/modules/server'

/**
 * GET /api/cron/wizyty — co godzinę: przypomnienia przed wizytą (wg ustawień firmy, bez dubli)
 * i zamykanie wygasłych propozycji terminów. Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 60
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const deadline = Date.now() + 50_000
  try {
    const now = new Date()
    const [{ data: appts }, { data: offers }] = await Promise.all([
      db().from('booking_appointments').select('company_id').eq('status', 'confirmed').gt('starts_at', now.toISOString()).lt('starts_at', new Date(now.getTime() + 8 * 86400000).toISOString()).limit(20000),
      db().from('booking_offers').select('company_id').eq('status', 'open').limit(20000),
    ])
    const ids = [...new Set([...(appts ?? []), ...(offers ?? [])].map(r => r.company_id))]
    const skip = await companiesWithModuleDisabled(ids, 'bookings')
    let reminders = 0
    let expired = 0
    for (const id of ids) {
      if (skip.has(id) || Date.now() > deadline) continue
      const r = await runReminders(id, now).catch(e => {
        console.error('[cron/wizyty]', id, (e as Error).message)
        return { reminders: 0, expired: 0 }
      })
      reminders += r.reminders
      expired += r.expired
    }
    return NextResponse.json({ companies: ids.length, reminders, expired })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message })
  }
}
