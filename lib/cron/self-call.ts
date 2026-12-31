/**
 * Wywołanie innego endpointu crona tej aplikacji „w tle” (czekamy najwyżej 3 s na start).
 * Adres to publiczna domena aplikacji, a nie request.nextUrl.origin: cron Vercela woła adres
 * wdrożenia (*.vercel.app), który jest za ochroną Vercel Authentication, więc wywołanie tam
 * kończyło się 401 i drugi endpoint w ogóle nie startował.
 */
export async function startCronJob(path: string, secret: string): Promise<'started' | 'failed'> {
  const base = (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
  const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET
  try {
    const res = await fetch(`${base}${path}`, {
      headers: { authorization: `Bearer ${secret}`, ...(bypass ? { 'x-vercel-protection-bypass': bypass } : {}) },
      signal: AbortSignal.timeout(3_000),
    })
    // Każda odpowiedź błędu (401/403, 404, 5xx w pierwszych 3 s) znaczy, że zadanie nie ruszyło albo od razu padło
    return res.ok ? 'started' : 'failed'
  } catch {
    // Przerwane po 3 s: endpoint działa dalej sam
    return 'started'
  }
}
