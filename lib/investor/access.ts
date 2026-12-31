import { createServiceRoleClient } from '@/lib/supabase/server'
import { emailTrustedForMatching } from '@/lib/auth/trusted-email'
import { likeExact } from './core'

/** Lekki test do sesji i logowania (bez ciężkich importów panelu). Plik identyczny w PL, SK i UA. */
/** Czy osoba ma jakiekolwiek udziały z dostępem do panelu (do sesji i strony startowej). */
export async function isInvestor(userId: string, email: string | null | undefined): Promise<boolean> {
  const db = createServiceRoleClient()
  const byId = await db.from('investor_stakes').select('id').eq('user_id', userId).eq('panel_access', true).limit(1)
  if (byId.error) return false
  if (byId.data?.length) return true
  // Po e-mailu tylko konta z prawdziwym adresem (jak w investorScope) – demo nie trafia do panelu cudzej spółki
  if (!email || !(await emailTrustedForMatching(userId))) return false
  const byMail = await db
    .from('investor_stakes')
    .select('id')
    .is('user_id', null)
    .ilike('email', likeExact(email))
    .eq('panel_access', true)
    .limit(1)
  return !byMail.error && !!byMail.data?.length
}
