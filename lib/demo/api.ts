import { apiError } from '@/lib/http/api-errors'
import { canAccessCompany } from '@/lib/auth/company-access'
import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

/** Zalogowany użytkownik (requireUser w trasie) musi mieć konto demo; trasa działa na jego własnych danych. */
export async function requireDemoUser(userId: string) {
  const { data } = await createServiceRoleClient().from('users').select('id, is_demo').eq('id', userId).maybeSingle()
  if (!(data as { is_demo?: boolean } | null)?.is_demo) {
    return { error: NextResponse.json({ error: 'Це працює лише в демо-акаунті' }, { status: 403 }) }
  }
  return { userId }
}

/** Jak wyżej i (opcjonalnie) dostęp do tej firmy demo. */
export async function requireDemoOwner(userId: string, companyId?: unknown) {
  const s = { uid: userId }
  const supabase = createServiceRoleClient()
  const { data: u } = await supabase.from('users').select('id, is_demo').eq('id', s.uid).maybeSingle()
  if (!(u as { is_demo?: boolean } | null)?.is_demo) {
    return { error: NextResponse.json({ error: 'Це працює лише в демо-акаунті' }, { status: 403 }) }
  }
  if (companyId !== undefined) {
    if (typeof companyId !== 'string' || !companyId)
      return { error: NextResponse.json({ error: 'Не вказано компанію' }, { status: 400 }) }
    const { data: c } = await supabase.from('companies').select('id, is_demo').eq('id', companyId).maybeSingle()
    if (!(c as { is_demo?: boolean } | null)?.is_demo || !(await canAccessCompany({ id: s.uid }, companyId))) {
      return { error: NextResponse.json({ error: 'Це не ваша демо-компанія' }, { status: 403 }) }
    }
  }
  return { userId: s.uid }
}
