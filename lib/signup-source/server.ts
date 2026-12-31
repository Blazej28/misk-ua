import { createServiceRoleClient } from '@/lib/supabase/server'
import { appUrl, exactILike, trySendEmail } from '@/lib/team-server'
import { sendPushToUser } from '@/lib/push/send'
import { emailInDetails, signupSourceText, SIGNUP_SOURCE_ASKS_PERSON, type SignupSourceInput } from './core'

export interface SignupSourceContext {
  userId: string
  name: string
  email: string
  accountType: 'office' | 'new' | 'company'
  companyName: string | null
  /** Kod z programu polecającego (/p/KOD), jeśli rejestracja przyszła z linku. */
  programCode: string | null
}

/**
 * „Znamy?”: szuka w MiSK osoby wpisanej w „Kto Cię polecił?” – po e-mailu albo po dokładnym imieniu i nazwisku.
 * Zwraca konto tylko przy jednym pewnym trafieniu (dwie „Anny Kowalskie” = nie zgadujemy).
 */
async function findKnownReferrer(details: string | null): Promise<{ id: string; name: string; email: string } | null> {
  if (!details) return null
  const supabase = createServiceRoleClient()
  const email = emailInDetails(details)
  if (email) {
    const { data } = await supabase.from('users').select('id, name, email').ilike('email', exactILike(email)).limit(2)
    if (data?.length === 1) return data[0] as { id: string; name: string; email: string }
  }
  const name = details.split(/[,(;]/)[0].trim()
  if (name.length < 5 || !name.includes(' ')) return null
  const { data } = await supabase.from('users').select('id, name, email').ilike('name', exactILike(name)).limit(2)
  return data?.length === 1 ? (data[0] as { id: string; name: string; email: string }) : null
}

/** Zapisuje odpowiedź i wysyła ją superadminowi (e-mail + push). Błędy tylko w logu – rejestracja ich nie widzi. */
export async function saveSignupSource(input: SignupSourceInput | null, ctx: SignupSourceContext): Promise<void> {
  if (!input && !ctx.programCode) return
  const supabase = createServiceRoleClient()
  const known =
    input?.source && SIGNUP_SOURCE_ASKS_PERSON.has(input.source) ? await findKnownReferrer(input.details) : null

  const { error } = await supabase.from('signup_sources').insert({
    user_id: ctx.userId,
    source: input?.source ?? null,
    details: input?.details ?? null,
    known_referrer_id: known?.id ?? null,
    program_code: ctx.programCode,
    account_type: ctx.accountType,
  })
  if (error) {
    console.error('[signup-source] zapis:', error.message)
    return
  }
  if (!input) return

  const { data: admins } = await supabase.from('users').select('id, email').eq('role', 'super_admin').limit(10)
  const kind = ctx.accountType === 'office' ? 'biuro rachunkowe' : ctx.accountType === 'new' ? 'bez firmy' : 'firma'
  const answer = signupSourceText(input.source, input.details)
  const title = `Skąd nowe konto: ${answer}`.slice(0, 120)
  const text = [
    `Nowa rejestracja w MiSK (${kind}).`,
    `Kto: ${ctx.name} (${ctx.email})${ctx.companyName ? `, ${ctx.companyName}` : ''}`,
    `Skąd się o nas dowiedział(a): ${answer}`,
    known
      ? `Znamy polecającego: tak, konto w MiSK – ${known.name} (${known.email}).`
      : input.source && SIGNUP_SOURCE_ASKS_PERSON.has(input.source)
        ? 'Znamy polecającego: nie znaleziono konta o tym imieniu i nazwisku ani e-mailu.'
        : '',
    ctx.programCode ? `Link polecający: ${ctx.programCode}` : '',
    '',
    'Wszystkie odpowiedzi: Panel superadmina → „Skąd klienci”.',
  ]
    .filter(s => s !== '')
    .join('\n')
  const to = (admins ?? []).map(a => a.email as string).filter(Boolean)
  await trySendEmail(to, title, text, { label: 'Otwórz „Skąd klienci”', url: `${appUrl()}/nimda/skad-klienci` })
  await Promise.all(
    (admins ?? []).map(a =>
      sendPushToUser(a.id as string, {
        title: 'Skąd nowe konto',
        body: `${ctx.name}: ${answer}`.slice(0, 160),
        url: '/nimda/skad-klienci',
        tag: 'signup-source',
      }).catch(() => 0),
    ),
  )
}
