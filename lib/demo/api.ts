import { NextResponse } from 'next/server'
import { hasCompanyAccess } from '@/lib/session'
import { createServiceRoleClient } from '@/lib/supabase/server'

/** Zalogowany użytkownik (requireUser w trasie) musi mieć konto demo i (opcjonalnie) dostęp do tej firmy demo. */
export async function requireDemoOwner(userId: string, companyId?: unknown) {
  const s = { uid: userId }
  const supabase = createServiceRoleClient()
  const { data: u } = await supabase.from('users').select('id, is_demo').eq('id', s.uid).maybeSingle()
  if (!(u as { is_demo?: boolean } | null)?.is_demo) {
    return { error: NextResponse.json({ error: 'Це працює лише в демо-акаунті' }, { status: 403 }) }
  }
  if (companyId !== undefined) {
    if (typeof companyId !== 'string' || !companyId) return { error: NextResponse.json({ error: 'Не вказано компанію' }, { status: 400 }) }
    const { data: c } = await supabase.from('companies').select('id, is_demo').eq('id', companyId).maybeSingle()
    if (!(c as { is_demo?: boolean } | null)?.is_demo || !(await hasCompanyAccess(s.uid, companyId))) {
      return { error: NextResponse.json({ error: 'Це не ваша демо-компанія' }, { status: 403 }) }
    }
  }
  return { userId: s.uid }
}
