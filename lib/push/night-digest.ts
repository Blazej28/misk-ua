import { createServiceRoleClient } from '@/lib/supabase/server'
import { sendPushToUser } from '@/lib/push/send'
import { NIGHT_FROM_HOUR, NIGHT_TO_HOUR, localHour } from '@/lib/push/quiet'
import { APP_TIME_ZONE } from '@/lib/country'
import { allRows } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

/**
 * „Nowe w nocy”: w ciszy nocnej (21:00–7:00) automatyczne powiadomienia czekają w dzwonku. W pierwszej godzinie
 * po ciszy (cron co godzinę) każda osoba z zapisanym urządzeniem i nieprzeczytanymi powiadomieniami z nocy
 * dostaje jeden zbiorczy dymek zamiast serii nocnych.
 */

const NIGHT_HOURS = (24 - NIGHT_FROM_HOUR + NIGHT_TO_HOUR) % 24

export function nightDigestText(count: number): { title: string; body: string } {
  const word =
    count === 1
      ? 'powiadomienie'
      : count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14)
        ? 'powiadomienia'
        : 'powiadomień'
  return {
    title: 'Nowe w nocy',
    body: `Czeka ${count} ${word}. Otwórz dzwonek w MiSK.`,
  }
}

export async function deliverNightDigest(now: Date = new Date()): Promise<{ users: number; skipped?: string }> {
  if (localHour(now, APP_TIME_ZONE) !== NIGHT_TO_HOUR) return { users: 0, skipped: 'poza godziną' }
  const db = createServiceRoleClient()
  const { data: subs } = await allRows(db.from('push_subscriptions').select('user_id'))
  const userIds = [...new Set((subs ?? []).map(s => String(s.user_id)))]
  if (!userIds.length) return { users: 0 }
  // od początku ciszy nocnej (z zapasem na to, że cron przychodzi kilka minut po pełnej godzinie)
  const since = new Date(now.getTime() - (NIGHT_HOURS + 1) * 3600_000).toISOString()
  const counts = new Map<string, number>()
  for (let i = 0; i < userIds.length; i += 200) {
    const { data } = await allRows(
      db
        .from('client_notifications')
        .select('assigned_to')
        .eq('status', 'unread')
        .gte('created_at', since)
        .in('assigned_to', userIds.slice(i, i + 200)),
    )
    for (const r of data ?? []) {
      const u = String(r.assigned_to)
      counts.set(u, (counts.get(u) ?? 0) + 1)
    }
  }
  const date = todayInCountry(now)
  let users = 0
  for (const [userId, count] of counts) {
    const { title, body } = nightDigestText(count)
    const sent = await sendPushToUser(userId, { title, body, url: '/', tag: `misk-rano-${date}` }).catch(() => 0)
    if (sent) users++
  }
  return { users }
}
