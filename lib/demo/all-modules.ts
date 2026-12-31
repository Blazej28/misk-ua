import { companyIdsForUser } from '@/lib/auth/company-access'
import type { SessionUser } from '@/lib/session'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { linkedDemoEmail } from '@/lib/demo/linked'

type DemoUser = SessionUser & { is_demo?: boolean; phone?: string | null }

/** Konto demo przypięte do superadmina („Testowa księgowa” / „Testowa firma”) albo null. */
async function superAdminDemoUser(demoUserId: string): Promise<DemoUser | null> {
  const db = createServiceRoleClient()
  const [{ data: demo }, { data: admins }] = await Promise.all([
    db.from('users').select('id, email, name, role, phone, is_demo').eq('id', demoUserId).maybeSingle(),
    db.from('users').select('id').eq('role', 'super_admin').limit(10),
  ])
  const d = demo as DemoUser | null
  if (!d?.is_demo || !((admins ?? []) as { id: string }[]).some(a => linkedDemoEmail(a.id) === d.email)) return null
  return d
}

export async function isSuperAdminDemoUser(demoUserId: string): Promise<boolean> {
  return (await superAdminDemoUser(demoUserId)) !== null
}

/**
 * Testowe panele superadmina pokazują program z włączonymi wszystkimi modułami (do prezentacji),
 * a zwykłe demo tylko moduły pasujące do branży (DEMO_INFO.disabledModules).
 * Działa wyłącznie na firmach demo konta demo przypiętego do superadmina; dla innych kont nic nie zmienia.
 */
export async function enableAllModulesForSuperAdminDemo(demoUserId: string): Promise<void> {
  const d = await superAdminDemoUser(demoUserId)
  if (!d) return
  const ids = (await companyIdsForUser(d)) ?? []
  if (!ids.length) return
  const db = createServiceRoleClient()
  const { error } = await db.from('companies').update({ disabled_modules: [] }).in('id', ids).eq('is_demo', true)
  if (error) console.error('[demo/all-modules]', error.message)
}
