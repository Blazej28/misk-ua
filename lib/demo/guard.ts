import { createServiceRoleClient } from '@/lib/supabase/server'
import { SESSION_COOKIE, verifySession } from '@/lib/auth/session-token'

export { DEMO_BLOCKED_MESSAGE } from './kinds'

/**
 * Izolacja kont demo: nic z demo nie może wyjść na zewnątrz (e-mail, SMS, WhatsApp, KSeF).
 *
 * Dwie niezależne blokady:
 * 1. Żądanie z sesji demo (znacznik `demo` w podpisanym ciasteczku) – wszystko, co klika osoba w demo.
 * 2. Adresat jest kontem demo albo firma jest firmą demo – zadania w tle (cron), które nie mają sesji.
 */

/** Czy bieżące żądanie pochodzi z sesji demo. Poza żądaniem (cron, skrypt) zwraca false. */
export async function isDemoRequest(): Promise<boolean> {
  try {
    const { cookies } = await import('next/headers')
    const store = await cookies()
    const s = verifySession(store.get(SESSION_COOKIE)?.value)
    return !!s?.demo
  } catch {
    return false
  }
}

const norm = (v: string) => v.trim().toLowerCase()

/**
 * Konto demo blokuje wysyłki na swój adres tylko wtedy, gdy adres jest jego: potwierdzony kodem z e-maila
 * (users.demo_verified_at, migracja 336) albo techniczny adres demo przypiętego do prawdziwego konta
 * (@demo.misk.work, lib/demo/linked.ts). Konto demo założone na cudzy, niepotwierdzony adres nie blokuje
 * tej osobie wiadomości z prawdziwych firm (I-01, przegląd architektury).
 */
const LINKED_DEMO_DOMAIN = '@demo.misk.work'
type DemoRow = { email?: string | null; demo_verified_at?: string | null }
const blocks = (r: DemoRow) =>
  !!r.demo_verified_at ||
  String(r.email ?? '')
    .toLowerCase()
    .endsWith(LINKED_DEMO_DOMAIN)

/** Konta demo pasujące do filtra; baza bez kolumny z migracji 336 – jak dawniej (każde konto demo blokuje). */
async function demoRows(filter: (q: ReturnType<typeof demoQuery>) => ReturnType<typeof demoQuery>): Promise<DemoRow[]> {
  const { data, error } = await filter(demoQuery('email, demo_verified_at'))
  if (!error) return (data ?? []) as DemoRow[]
  if (!/demo_verified_at/.test(error.message)) return []
  const old = await filter(demoQuery('email'))
  return ((old.data ?? []) as DemoRow[]).map(r => ({ ...r, demo_verified_at: 'legacy' }))
}
function demoQuery(cols: string) {
  return createServiceRoleClient().from('users').select(cols).eq('is_demo', true)
}

/** Czy któryś z adresów e-mail należy do (potwierdzonego) konta demo. */
export async function anyDemoEmail(emails: string[]): Promise<boolean> {
  const list = [...new Set(emails.map(norm).filter(Boolean))]
  if (!list.length) return false
  try {
    if ((await demoRows(q => q.in('email', list).limit(20))).some(blocks)) return true
    // e-mail w bazie bywa zapisany z wielkimi literami
    const ci = await demoRows(q =>
      q.or(list.map(e => `email.ilike.${e.replace(/[,()*%_\\]/g, '')}`).join(',')).limit(20),
    )
    return ci.some(blocks)
  } catch {
    return false
  }
}

/** Czy numer telefonu należy do (potwierdzonego) konta demo. */
export async function anyDemoPhone(phones: string[]): Promise<boolean> {
  const list = [...new Set(phones.map(p => p.replace(/^whatsapp:/, '').replace(/[\s()-]/g, '')).filter(Boolean))]
  if (!list.length) return false
  try {
    return (await demoRows(q => q.in('phone', list).limit(20))).some(blocks)
  } catch {
    return false
  }
}

/** Czy firma jest firmą demo. */
export async function isDemoCompany(companyId: string | null | undefined): Promise<boolean> {
  if (!companyId) return false
  try {
    const { data } = await createServiceRoleClient()
      .from('companies')
      .select('is_demo')
      .eq('id', companyId)
      .maybeSingle()
    return (data as { is_demo?: boolean } | null)?.is_demo === true
  } catch {
    return false
  }
}

/** Które z podanych firm są firmami demo (do pomijania w zadaniach w tle). */
export async function demoCompanySet(companyIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(companyIds.filter(Boolean))]
  if (!ids.length) return new Set()
  try {
    const { data } = await createServiceRoleClient().from('companies').select('id').eq('is_demo', true).in('id', ids)
    return new Set((data ?? []).map((r: { id: string }) => r.id))
  } catch {
    return new Set()
  }
}
