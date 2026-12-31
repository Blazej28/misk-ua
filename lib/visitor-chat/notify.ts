import type { createServiceRoleClient } from '@/lib/supabase/server'

/** Kto dostaje e-maile o kontaktach i pytaniach gości: VISITOR_LEADS_NOTIFY_EMAIL albo adresy superadminów. */
export async function visitorNotifyRecipients(supabase: ReturnType<typeof createServiceRoleClient>): Promise<string[]> {
  const to = (process.env.VISITOR_LEADS_NOTIFY_EMAIL ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
  if (to.length) return to
  const { data } = await supabase.from('users').select('email').eq('role', 'super_admin').limit(5)
  return (data ?? []).map(u => u.email as string).filter(Boolean)
}
