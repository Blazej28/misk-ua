import { createServiceRoleClient } from '@/lib/supabase/server'

/** Tyle dni trzymamy błędy widziane przez użytkowników: po kwartale nie służą już żadnej naprawie (audyt T2-07). */
export const ERROR_KEEP_DAYS = 90

export async function purgeOldUserErrors(now = Date.now()): Promise<{ deleted: number }> {
  const { count, error } = await createServiceRoleClient()
    .from('user_error_events')
    .delete({ count: 'exact' })
    .lt('created_at', new Date(now - ERROR_KEEP_DAYS * 86_400_000).toISOString())
  if (error) throw new Error(error.message)
  return { deleted: count ?? 0 }
}
