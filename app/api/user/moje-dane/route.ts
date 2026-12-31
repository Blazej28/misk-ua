import { NextResponse } from 'next/server'
import { getRealSessionUser } from '@/lib/session'
import { jsonError } from '@/lib/auth/company-access'
import { keyRateLimited } from '@/lib/security/ip-rate-limit'
import { personalExport } from '@/lib/privacy/personal-export'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** GET /api/user/moje-dane — „Pobierz swoje dane”: plik JSON z danymi konta zalogowanej osoby (w „Widoku jako” też jej własnymi). */
export async function GET() {
  const user = await getRealSessionUser()
  if (!user) return jsonError(401, 'Zaloguj się')
  if (await keyRateLimited('moje-dane', user.id, 5, 60 * 60 * 1000))
    return jsonError(429, 'Plik można pobrać najwyżej 5 razy na godzinę. Spróbuj później.')
  try {
    const data = await personalExport(user.id)
    return new NextResponse(JSON.stringify({ 'Data pliku': new Date().toISOString(), ...data }, null, 2), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="moje-dane-misk.json"',
        'Cache-Control': 'no-store',
      },
    })
  } catch (e) {
    console.error('[moje-dane]', (e as Error).message)
    return jsonError(500, 'Nie udało się przygotować pliku. Spróbuj ponownie.')
  }
}
