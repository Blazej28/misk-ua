import { createServiceRoleClient } from '@/lib/supabase/server'
import { appUrl, newCompanyUserId, trySendEmail } from '@/lib/team-server'
import { DEFAULT_PERMISSIONS } from '@/lib/team'
import { accountantCompanyIds, ownerAdminCompanyIds } from '@/lib/auth/company-access'
import { normalizeCode } from './core'

/**
 * Strona powitalna linku polecającego (/polecenie/KOD, z /p/KOD) i przypięcie klienta do polecającej księgowej.
 *
 * Gdy link należy do księgowej albo biura, osoba z linku wybiera: „Chcę być klientem tego biura” (firma od razu
 * dostaje polecającą jako główną księgową), „Mam już swoją księgową” (zwykłe konto firmy) albo „Jestem biurem”.
 * Zalogowany Właściciel/Administrator może z tej strony przypiąć do biura firmę, którą już ma w MiSK.
 */

type Db = ReturnType<typeof createServiceRoleClient>

export interface ReferrerInfo {
  code: string
  /** Imię i nazwisko osoby polecającej. */
  name: string
  /** Nazwa biura (link „jako firma” albo firma biura, której osoba jest Właścicielem). */
  officeName: string | null
  /** Link księgowej/biura: można zostać klientem tego biura. */
  isOffice: boolean
  userId: string | null
}

const OFFICE_ROLES = ['accountant', 'accountant_admin']

/** Kto poleca: tylko aktywny (niezablokowany) kod; nieznany kod = null. */
export async function referrerInfo(rawCode: unknown, db: Db = createServiceRoleClient()): Promise<ReferrerInfo | null> {
  const code = normalizeCode(rawCode)
  if (!code) return null
  const { data: row } = await db
    .from('referral_codes')
    .select('code, user_id, company_id, blocked')
    .eq('code', code)
    .maybeSingle()
  if (!row || row.blocked) return null
  const userId = (row.user_id as string | null) ?? null
  const [{ data: user }, { data: codeCompany }] = await Promise.all([
    userId
      ? db.from('users').select('id, name, role, is_demo').eq('id', userId).maybeSingle()
      : Promise.resolve({ data: null }),
    row.company_id
      ? db.from('companies').select('name, deleted_at').eq('id', row.company_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  const u = user as { id: string; name: string | null; role: string | null; is_demo?: boolean | null } | null
  if (u?.is_demo) return null
  const companyName =
    codeCompany && !(codeCompany as { deleted_at?: string | null }).deleted_at
      ? String((codeCompany as { name?: string | null }).name ?? '') || null
      : null

  const isOffice = !!u && OFFICE_ROLES.includes(String(u.role ?? ''))

  let officeName = companyName
  if (u && isOffice && !officeName && u.role === 'accountant_admin') {
    const ids = await ownerAdminCompanyIds(u.id)
    const { data: own } = ids.length
      ? await db.from('companies').select('name, deleted_at, is_demo').in('id', ids.slice(0, 20))
      : { data: [] }
    const firm = ((own ?? []) as { name: string; deleted_at: string | null; is_demo?: boolean | null }[]).find(
      c => !c.deleted_at && !c.is_demo,
    )
    officeName = firm?.name ?? null
  }

  return {
    code,
    name: String(u?.name ?? '').trim() || companyName || 'MiSK',
    officeName,
    isOffice,
    userId: u?.id ?? null,
  }
}

/** Uprawnienia polecającej w firmie klienta: zwykła Księgowa + „Główna księgowa”. */
export const REFERRER_ACCOUNTANT_PERMISSIONS = [...DEFAULT_PERMISSIONS.accountant, 'chief_accountant']

/**
 * Przypina firmę klienta do polecającej księgowej: rola Księgowa z uprawnieniem głównej księgowej
 * i powiązanie osoby z księgową (user_accountants; główna, gdy osoba nie ma jeszcze głównej księgowej).
 * Klient może później zmienić księgową w Użytkownikach firmy (powiązanie nie jest blokowane).
 */
export async function attachClientToReferrer(input: {
  referrer: ReferrerInfo
  companyId: string
  companyName: string
  clientUserId: string
  clientName: string
  db?: Db
}): Promise<{ attached: boolean; already?: boolean; error?: string }> {
  const db = input.db ?? createServiceRoleClient()
  const accountantId = input.referrer.userId
  if (!input.referrer.isOffice || !accountantId) return { attached: false, error: 'not_office' }
  if (accountantId === input.clientUserId) return { attached: false, error: 'self' }

  const already = (await accountantCompanyIds(accountantId)).includes(input.companyId)
  if (!already) {
    const { error } = await db.from('company_users').insert({
      id: newCompanyUserId(),
      company_id: input.companyId,
      user_id: accountantId,
      role: 'accountant',
      permissions: REFERRER_ACCOUNTANT_PERMISSIONS,
    })
    if (error) return { attached: false, error: error.message }
  }

  const { data: primary } = await db
    .from('user_accountants')
    .select('accountant_user_id')
    .match({ user_id: input.clientUserId, is_primary: true })
    .limit(1)
  const hasOtherPrimary = (primary ?? []).some(p => String(p.accountant_user_id) !== accountantId)
  await db
    .from('user_accountants')
    .upsert(
      {
        user_id: input.clientUserId,
        accountant_user_id: accountantId,
        is_primary: !hasOtherPrimary,
        is_locked: false,
      },
      { onConflict: 'user_id,accountant_user_id' },
    )
    .then(({ error }) => {
      if (error) console.error('[polecenie] user_accountants:', error.message)
    })

  if (!already) {
    const { data: acc } = await db.from('users').select('email').eq('id', accountantId).maybeSingle()
    const email = (acc as { email?: string | null } | null)?.email
    if (email)
      await trySendEmail(
        [email],
        `Nowy klient z Twojego linku: ${input.companyName}`,
        `${input.clientName} wybrał(a) Twoje biuro przez Twój link polecający i firma ${input.companyName} ` +
          `jest już przypięta do Ciebie jako głównej księgowej.\n\nZnajdziesz ją na liście klientów w Trybie księgowej. ` +
          `Klient może pisać do Ciebie w Wiadomościach.`,
        { label: 'Otwórz Panel księgowej', url: `${appUrl()}/` },
      ).catch(() => undefined)
  }
  return { attached: true, already }
}

/** Firmy zalogowanej osoby, które może przypiąć do biura (Właściciel albo Administrator; bez usuniętych i demo). */
export async function attachableCompanies(
  userId: string,
  accountantId: string | null,
  db: Db = createServiceRoleClient(),
) {
  const ids = await ownerAdminCompanyIds(userId)
  if (!ids.length) return [] as { id: string; name: string; attached: boolean }[]
  const [{ data: companies }, accIds] = await Promise.all([
    db.from('companies').select('id, name, deleted_at, is_demo').in('id', ids),
    accountantId ? accountantCompanyIds(accountantId) : Promise.resolve([] as string[]),
  ])
  const attached = new Set(accIds)
  return (companies ?? [])
    .filter(c => !c.deleted_at && !c.is_demo)
    .map(c => ({ id: String(c.id), name: String(c.name ?? ''), attached: attached.has(String(c.id)) }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
