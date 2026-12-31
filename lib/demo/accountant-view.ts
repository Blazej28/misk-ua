import crypto from 'crypto'
import bcrypt from 'bcryptjs'
import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * „Pokaż panel mojej księgowej” w demo firmy.
 *
 * Właściciel firmy demo dostaje „swoją księgową”: osobne konto demo (bez hasła, bez prawdziwego
 * e-maila) z rolą „Księgowa” w tej firmie. Przycisk na pasku demo przełącza sesję na to konto,
 * więc osoba widzi Panel księgowej z własną firmą jako klientem. Sesja właściciela czeka
 * w ciasteczku DEMO_OWNER_COOKIE i wraca przyciskiem „Wróć do widoku firmy”.
 */

export { DEMO_OWNER_COOKIE } from '@/lib/auth/session-token'

export const DEMO_ACCOUNTANT_NAME = 'Księgowa (demo)'

/** Początek technicznego adresu konta księgowej demo (sprzątanie: lib/demo/guest.ts). */
export const DEMO_ACCOUNTANT_EMAIL_PREFIX = 'ksiegowa-'

/** Stały, nieistniejący adres konta księgowej przypiętej do właściciela demo. */
export function demoAccountantEmail(ownerUserId: string): string {
  const h = crypto
    .createHash('sha256')
    .update('demo-accountant:' + ownerUserId)
    .digest('hex')
    .slice(0, 20)
  return `${DEMO_ACCOUNTANT_EMAIL_PREFIX}${h}@demo.misk.work`
}

/** Konto księgowej demo właściciela (istniejące albo nowe) z rolą „Księgowa” w podanej firmie demo. */
export async function ensureDemoAccountant(ownerUserId: string, companyId: string): Promise<string> {
  const supabase = createServiceRoleClient()
  const email = demoAccountantEmail(ownerUserId)
  const now = new Date().toISOString()
  const { data: existing } = await supabase.from('users').select('id, is_demo').eq('email', email).maybeSingle()
  const ex = existing as { id: string; is_demo?: boolean } | null
  if (ex && !ex.is_demo) throw new Error('Konto księgowej demo jest zajęte')
  let accId = ex?.id ?? null
  if (!accId) {
    accId = `user-demo-acc-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`
    const { error } = await supabase.from('users').insert({
      id: accId,
      email,
      name: DEMO_ACCOUNTANT_NAME,
      phone: null,
      role: 'company_owner',
      // Hasła nikt nie zna: na to konto wchodzi się tylko przyciskiem z demo firmy
      password_hash: await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 12),
      is_demo: true,
      created_at: now,
      updated_at: now,
      last_login_at: now,
    })
    if (error) throw new Error('users: ' + error.message)
  }
  const { data: link } = await supabase
    .from('company_users')
    .select('id, role')
    .eq('company_id', companyId)
    .eq('user_id', accId)
    .maybeSingle()
  if (!link) {
    const { error } = await supabase.from('company_users').insert({
      id: `cu-demo-acc-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      company_id: companyId,
      user_id: accId,
      role: 'accountant',
      is_primary_contact: false,
    })
    if (error) throw new Error('company_users: ' + error.message)
  } else if ((link as { role?: string }).role !== 'accountant') {
    await supabase
      .from('company_users')
      .update({ role: 'accountant' })
      .eq('id', (link as { id: string }).id)
  }
  return accId
}

/** Usuwa konto księgowej demo właściciela (razem z kontem demo właściciela). */
export async function removeDemoAccountant(ownerUserId: string): Promise<void> {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('users')
    .select('id, is_demo')
    .eq('email', demoAccountantEmail(ownerUserId))
    .maybeSingle()
  const u = data as { id: string; is_demo?: boolean } | null
  if (!u?.is_demo) return
  await supabase.from('company_users').delete().eq('user_id', u.id)
  await supabase.from('users').delete().eq('id', u.id).eq('is_demo', true)
}
