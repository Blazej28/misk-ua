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

/** Czy któryś z adresów e-mail należy do konta demo. */
export async function anyDemoEmail(emails: string[]): Promise<boolean> {
  const list = [...new Set(emails.map(norm).filter(Boolean))]
  if (!list.length) return false
  try {
    const { data, error } = await createServiceRoleClient().from('users').select('email').eq('is_demo', true).in('email', list).limit(1)
    if (error) return false
    if (data && data.length) return true
    // e-mail w bazie bywa zapisany z wielkimi literami
    const { data: ci } = await createServiceRoleClient()
      .from('users')
      .select('email')
      .eq('is_demo', true)
      .or(list.map(e => `email.ilike.${e.replace(/[,()*%_\\]/g, '')}`).join(','))
      .limit(1)
    return !!ci && ci.length > 0
  } catch {
    return false
  }
}

/** Czy numer telefonu należy do konta demo. */
export async function anyDemoPhone(phones: string[]): Promise<boolean> {
  const list = [...new Set(phones.map(p => p.replace(/^whatsapp:/, '').replace(/[\s()-]/g, '')).filter(Boolean))]
  if (!list.length) return false
  try {
    const { data } = await createServiceRoleClient().from('users').select('id').eq('is_demo', true).in('phone', list).limit(1)
    return !!data && data.length > 0
  } catch {
    return false
  }
}

/** Czy firma jest firmą demo. */
export async function isDemoCompany(companyId: string | null | undefined): Promise<boolean> {
  if (!companyId) return false
  try {
    const { data } = await createServiceRoleClient().from('companies').select('is_demo').eq('id', companyId).maybeSingle()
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
