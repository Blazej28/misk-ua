import { createServiceRoleClient } from '@/lib/supabase/server'
import { MISK_PLATFORM_COMPANY_ID } from './misk-company'

/** Stały id wpisu w company_users: ten sam w migracji 412 i tutaj, więc bez duplikatów. */
const membershipId = (userId: string) => `cu-misk-${userId}`

/** Osoba z „Obsługi programu MiSK” widzi firmę „MiSK” w przełączniku firm (Poczta kontakt@, menu programu). */
export async function addToMiskCompany(userId: string): Promise<void> {
  const db = createServiceRoleClient()
  const { data: platform } = await db.from('companies').select('id').eq('id', MISK_PLATFORM_COMPANY_ID).maybeSingle()
  if (!platform) return
  await db
    .from('company_users')
    .upsert(
      { id: membershipId(userId), user_id: userId, company_id: MISK_PLATFORM_COMPANY_ID, role: 'company_admin' },
      { onConflict: 'id', ignoreDuplicates: true },
    )
}

/** Po odebraniu dostępu do obsługi programu znika też firma „MiSK”. */
export async function removeFromMiskCompany(userId: string): Promise<void> {
  await createServiceRoleClient()
    .from('company_users')
    .delete()
    .eq('id', membershipId(userId))
    .eq('company_id', MISK_PLATFORM_COMPANY_ID)
}
