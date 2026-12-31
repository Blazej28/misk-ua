import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { companyIdsForUser, requireUser } from '@/lib/auth/company-access'
import { cleanErrorDetail, cleanErrorMessage, ERROR_SOURCES, type ErrorSource } from '@/lib/errors/report-core'

export const dynamic = 'force-dynamic'

/** Najwyżej tyle zgłoszeń na osobę na minutę (na jedną instancję serwera) – pętla błędów nie zaleje tabeli. */
const PER_MINUTE = 30
const recent = new Map<string, number[]>()

/**
 * POST /api/errors  { errors: [{ message, path, company_id, source, detail? }] }
 * Zapisuje błędy, które zobaczył użytkownik (czerwony komunikat, błąd strony) w user_error_events
 * – podgląd w /nimda/bledy. Bez tabeli (migracja PL 239) nic nie zapisuje i nie zgłasza błędu.
 */
export async function POST(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const body = await request.json().catch(() => null)
  const list = Array.isArray(body?.errors) ? (body.errors as Record<string, unknown>[]).slice(0, 10) : []
  if (!list.length) return new NextResponse(null, { status: 204 })

  const now = Date.now()
  const times = (recent.get(u.user.id) ?? []).filter(t => now - t < 60_000)
  const room = Math.max(0, PER_MINUTE - times.length)
  if (!room) return new NextResponse(null, { status: 204 })

  const allowed = new Set((await companyIdsForUser(u.user, { write: false })) ?? [])
  const rows = list
    .map(e => {
      const message = cleanErrorMessage(e?.message)
      if (!message) return null
      const source: ErrorSource = ERROR_SOURCES.includes(e?.source as ErrorSource) ? (e.source as ErrorSource) : 'toast'
      // Pełna ścieżka ekranu (z id faktury), bez parametrów adresu
      const raw = typeof e?.path === 'string' ? e.path.split(/[?#]/)[0] : ''
      const path = raw.startsWith('/') ? raw.slice(0, 300) : null
      const company =
        typeof e?.company_id === 'string' && (allowed.has(e.company_id) || u.user.role === 'super_admin')
          ? e.company_id
          : null
      const detail = cleanErrorDetail(e?.detail)
      return {
        user_id: u.user.previewBy?.id ?? u.user.id,
        user_name: u.user.previewBy ? `${u.user.previewBy.name} (jako ${u.user.name})` : u.user.name || u.user.email,
        company_id: company,
        path,
        source,
        message,
        detail,
      }
    })
    .filter(<T>(r: T | null): r is T => r !== null)
    .slice(0, room)
  if (!rows.length) return new NextResponse(null, { status: 204 })
  recent.set(u.user.id, [...times, ...rows.map(() => now)])
  await createServiceRoleClient()
    .from('user_error_events')
    .insert(rows)
    .then(
      () => null,
      () => null,
    )
  return new NextResponse(null, { status: 204 })
}
