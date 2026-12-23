import { createServerClient } from '@supabase/ssr'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { cookies, headers } from 'next/headers'
import { SESSION_COOKIE, verifySession } from '@/lib/auth/session-token'
import { piiFetch } from '@/lib/security/pii-at-rest'
import { pagedFetch } from '@/lib/supabase/paged-fetch'

/**
 * Especially important if using Fluid compute: Don't put this client in a
 * global variable. Always create a new client within each function when using
 * it.
 */
export async function createClient() {
  const cookieStore = await cookies()

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            )
          } catch {
            // The "setAll" method was called from a Server Component.
            // This can be ignored if you have middleware refreshing
            // user sessions.
          }
        },
      },
    },
  )
}

/**
 * Create a Supabase client with service role key for API routes.
 * This should be called inside request handlers, not at module level.
 */
export function createServiceRoleClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
  }
  // piiFetch: PESEL w bazie tylko zaszyfrowany (lib/security/pii-at-rest.ts), activityFetch: historia działań,
  // pagedFetch: wynik ponad 1000 wierszy w całości (limit PostgREST ucinał go po cichu)
  return createSupabaseClient(url, key, { global: { fetch: (input, init) => piiFetch(input, init, ((i, o) => pagedFetch(i, o, activityFetch as typeof fetch)) as typeof fetch) } })
}

/** Nagłówki przekazywane z przeglądarki do bazy (ostrzeżenie „Ktoś zmienił to w międzyczasie”). */
const PASS_HEADERS = ['x-misk-edit', 'x-misk-since', 'x-misk-force'] as const

/**
 * Każdy zapis do bazy (POST/PATCH/PUT/DELETE) z żądania zalogowanej osoby dostaje nagłówki:
 * x-misk-user (kto), x-misk-op (jedno kliknięcie = jedna operacja), x-misk-page (z jakiego ekranu).
 * Wyzwalacz misk_activity_capture() (migracja 289) zapisuje z nich historię działań i „Cofnij”.
 * Poza żądaniem (crony, webhooki bez sesji) nic nie dokładamy – takie zmiany nie trafiają do historii.
 */
async function activityFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
  if (method === 'GET' || method === 'HEAD') return fetch(input, init)
  let extra: Record<string, string> | null = null
  try {
    const [store, h] = await Promise.all([cookies(), headers()])
    const session = verifySession(store.get(SESSION_COOKIE)?.value)
    if (session?.uid) {
      extra = { 'x-misk-user': String(session.uid).slice(0, 80), 'x-misk-op': opId(h) }
      const ref = h.get('referer')
      if (ref) {
        try {
          extra['x-misk-page'] = new URL(ref).pathname.slice(0, 200)
        } catch {
          /* zły referer */
        }
      }
      for (const name of PASS_HEADERS) {
        const v = h.get(name)
        if (v) extra[name] = v.slice(0, 200)
      }
    }
  } catch {
    // Poza kontekstem żądania (cron, after()) – bez podpisu
  }
  if (!extra) return fetch(input, init)
  const merged = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
  for (const [k, v] of Object.entries(extra)) merged.set(k, encodeURIComponent(v) === v ? v : encodeURI(v))
  return fetch(input, { ...init, headers: merged })
}

const opIds = new WeakMap<object, string>()
/** Jedno żądanie HTTP = jedna operacja (kilka zapisów w nim cofa się razem). */
function opId(h: Headers): string {
  const given = h.get('x-misk-op') ?? h.get('x-vercel-id')
  if (given) return given.slice(0, 120)
  let id = opIds.get(h)
  if (!id) {
    id = `req:${crypto.randomUUID()}`
    opIds.set(h, id)
  }
  return id
}
