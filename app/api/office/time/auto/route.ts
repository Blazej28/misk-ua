import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { officeWriteBlocked, requireUser } from '@/lib/auth/company-access'
import { userMembershipsStrict } from '@/lib/office/time-server'
import { ofOffice, stampOffice } from '@/lib/office/time-scope'
import { SEGMENTS_PER_REQUEST } from '@/lib/office/auto-time-tracker'
import { cleanSegment, clockOffsetMs } from '@/lib/office/time-segments'
import { resolveOfficeCompany, type Membership } from '@/lib/office/office-company-core'
import { autoTrackedCompanies, warsawDate } from '@/lib/office/time-core'
import { APP_TIME_ZONE } from '@/lib/country'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }
/** Karta otwarta przed zmianą zapisu na odcinki wysyła { seconds }; większa porcja to błąd albo nadużycie. */
const MAX_CHUNK_SECONDS = 180

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE })
/** Błąd bazy to nie „zero minut”: przeglądarka zostawia ostatni potwierdzony czas i niewysłane odcinki. */
const unavailable = (e: unknown) => reply({ error: safeErrorText((e as Error)?.message) }, 500)

/** Czy czas przy firmie liczy się sam: osoba jest w niej księgową, a firma nie jest jej biurem. */
function isTracked(role: string, memberships: Membership[], companyId: string, office: string | null) {
  if (!companyId || role === 'super_admin') return false
  return autoTrackedCompanies(memberships, resolveOfficeCompany(memberships, office)).includes(companyId)
}

/** Zapisany czas tej osoby przy firmie dziś i w tym miesiącu, dla tego biura (i sprzed podziału na biura). */
async function readTotals(userId: string, companyId: string, office: string) {
  const day = warsawDate()
  const { data, error } = await createServiceRoleClient()
    .from('office_time_auto')
    .select('work_date, seconds, office_key')
    .eq('user_id', userId)
    .eq('company_id', companyId)
    .gte('work_date', `${day.slice(0, 7)}-01`)
    .lte('work_date', day)
  if (error) throw new Error(error.message)
  const sum = (rows: { seconds: unknown }[]) => rows.reduce((a, r) => a + (Number(r.seconds) || 0), 0)
  const rows = (data ?? []).filter(r => ofOffice(r, office))
  return { day, seconds: sum(rows.filter(r => r.work_date === day)), month_seconds: sum(rows) }
}

/** GET ?company_id=&office= – czy czas przy tej firmie liczy się sam i ile już jest dziś i w tym miesiącu (tej osoby). */
export async function GET(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id') ?? ''
  const office = sp.get('office')
  try {
    const memberships = await userMembershipsStrict(u.user.id)
    if (!isTracked(u.user.role, memberships, companyId, office) || (await officeWriteBlocked(u.user, office)))
      return reply({ track: false })
    const key = await stampOffice(u.user.id, memberships, office)
    return reply({ track: true, ...(await readTotals(u.user.id, companyId, key)) })
  } catch (e) {
    return unavailable(e)
  }
}

/**
 * POST { user_id, sent_at, company_id, office, segments: [{ id, company_id, office, started_at, ended_at }] }
 * – zapisuje odcinki pracy. Odpowiedź wymienia każdy odcinek: 'saved' (zapisany teraz albo już wcześniej – ten sam UUID
 * nie dolicza się drugi raz) albo 'rejected' (nie da się go zapisać nigdy). Przy błędzie bazy: 500 i nic nie jest
 * potwierdzone. Dzień liczy baza według czasu polskiego, z podziałem o północy.
 */
export async function POST(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>
  const now = Date.now()
  // Wspólny komputer: odcinki poprzednio zalogowanej osoby nie trafiają na konto obecnej
  if (body.user_id !== undefined && body.user_id !== u.user.id)
    return reply({ error: 'Czas należy do innego konta' }, 409)

  let raw = body.segments
  if (raw === undefined) {
    const seconds = Math.round(Number(body.seconds))
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > MAX_CHUNK_SECONDS)
      return reply({ error: 'Nieprawidłowy czas' }, 400)
    raw = [
      {
        id: randomUUID(),
        company_id: body.company_id,
        office: body.office,
        started_at: new Date(now - seconds * 1000).toISOString(),
        ended_at: new Date(now).toISOString(),
      },
    ]
  }
  if (!Array.isArray(raw) || !raw.length || raw.length > SEGMENTS_PER_REQUEST)
    return reply({ error: 'Nieprawidłowy czas' }, 400)

  try {
    const memberships = await userMembershipsStrict(u.user.id)
    // Zawieszone biuro: licznik stoi, a odcinki dostają „rejected”, żeby przeglądarka nie wysyłała ich w kółko
    const blocked = new Map<string | null, boolean>()
    const suspended = async (office: string | null) => {
      if (!blocked.has(office)) blocked.set(office, !!(await officeWriteBlocked(u.user, office)))
      return blocked.get(office)!
    }
    const offset = clockOffsetMs(body.sent_at, now)
    const rejected: string[] = []
    const ok: { id: string; company_id: string; office_key: string; started_at: string; ended_at: string }[] = []
    const stamps = new Map<string | null, string>()
    for (const r of raw) {
      const s = cleanSegment(r, offset, now)
      if (!s || !isTracked(u.user.role, memberships, s.company_id, s.office) || (await suspended(s.office))) {
        rejected.push(String((r as { id?: unknown } | null)?.id ?? ''))
        continue
      }
      if (!stamps.has(s.office)) stamps.set(s.office, await stampOffice(u.user.id, memberships, s.office))
      ok.push({
        id: s.id,
        company_id: s.company_id,
        office_key: stamps.get(s.office) ?? '',
        started_at: s.started_at,
        ended_at: s.ended_at,
      })
    }
    const results: { id: string; status: 'saved' | 'rejected'; seconds?: number }[] = rejected.map(id => ({
      id,
      status: 'rejected',
    }))
    if (ok.length) {
      const { data, error } = await createServiceRoleClient().rpc('office_time_segments_add', {
        p_user: u.user.id,
        p_segments: ok,
        p_tz: APP_TIME_ZONE,
      })
      if (error) throw new Error(error.message)
      for (const r of (data ?? []) as { segment_id: string; credited: number }[])
        results.push({ id: r.segment_id, status: 'saved', seconds: Number(r.credited) || 0 })
    }
    // Zapis już jest: błąd samego odczytu sum nie może wyglądać jak nieudany zapis
    const companyId = String(body.company_id ?? '')
    const office = typeof body.office === 'string' && body.office ? body.office : null
    const track = isTracked(u.user.role, memberships, companyId, office) && !(await suspended(office))
    const totals = track
      ? await stampOffice(u.user.id, memberships, office)
          .then(key => readTotals(u.user.id, companyId, key))
          .catch(() => null)
      : null
    return reply({ track, results, totals, ...(totals ? { seconds: totals.seconds } : {}) })
  } catch (e) {
    return unavailable(e)
  }
}
