import { isValidUaTaxId } from '@/lib/country/ua/ids'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess, type CompanyAccess } from '@/lib/auth/company-access'
import { isMissingTable } from '@/lib/db-missing'
import { parseEmails } from '@/lib/email/send'
import { todayWarsaw } from '@/lib/hr/contract-period'
import { defaultBalanceDate, type TheirSide } from '@/lib/salda/core'
import {
  BalanceError,
  listConfirmations,
  loadBalances,
  replyToRequest,
  sendRequest,
  type Actor,
} from '@/lib/salda/server'
import { keyRateLimited } from '@/lib/security/ip-rate-limit'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { isAccountantFor } from '@/lib/tax/access'
import { isTeamAdminRole } from '@/lib/team'

export const maxDuration = 60
export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'no-store' }

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: NO_STORE })
const isDate = (v: unknown): v is string =>
  typeof v === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))
const clean = (v: unknown, max: number) =>
  (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '') || null
const uuid = (v: unknown) => (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v) ? v : null)
/** Pisma wysyła i saldo potwierdza właściciel, administrator albo księgowa. */
const editor = (a: CompanyAccess) => isTeamAdminRole(a.role) || isAccountantFor(a)

function fail(e: unknown) {
  if (e instanceof BalanceError) return bad(e.message, e.status)
  if (isMissingTable(e as { message?: string }))
    return bad('Potwierdzenia sald są właśnie włączane. Spróbuj za chwilę.', 503)
  return bad(safeErrorText(e), safeErrorStatus(e))
}

/** GET /api/potwierdzenia-sald?company_id[&date][&buffer=1] – salda kontrahentów na dzień i rejestr pism. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  const today = todayWarsaw()
  const date = isDate(sp.get('date')) ? sp.get('date')! : defaultBalanceDate(today)
  try {
    const [balances, rows] = await Promise.all([
      loadBalances(companyId!, date, sp.get('buffer') === '1'),
      listConfirmations(companyId!),
    ])
    return NextResponse.json({ ...balances, date, today, rows, canEdit: editor(g.access) }, { headers: NO_STORE })
  } catch (e) {
    return fail(e)
  }
}

/**
 * POST /api/potwierdzenia-sald
 *  { action: 'send', company_id, date, buffer, party_key, email, address, channel: 'email' | 'print', stamp_id }
 *  { action: 'reply', company_id, date, buffer, party_key | party_name + party_nip, side, amount, email, address, note,
 *    stamp_id, send }
 */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!b) return bad('Nieprawidłowe dane')
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  if (!editor(g.access)) return bad('Salda potwierdza właściciel, administrator albo księgowa.', 403)
  const today = todayWarsaw()
  if (!isDate(b.date)) return bad('Podaj dzień, na który potwierdzasz saldo.')
  if (b.date > today) return bad('Saldo można potwierdzić najpóźniej na dzisiaj.')
  const emails = parseEmails(b.email)
  if (emails.bad.length || emails.ok.length > 1) return bad('Podaj jeden poprawny adres e-mail.')
  const email = emails.ok[0] ?? null
  const user = g.access.user
  const actor: Actor = { id: user.id, name: user.name || user.email, preview: !!g.access.previewBy }
  const common = {
    date: b.date,
    buffer: b.buffer === true,
    email,
    address: clean(b.address, 300),
    stampId: uuid(b.stamp_id),
  }
  /** Pisma i odpowiedzi idą na dowolny adres, więc razem mieszczą się w jednym dziennym limicie firmy. */
  const mailLimited = async () =>
    (await keyRateLimited('salda-mail', companyId!, 500, 86_400_000))
      ? bad('Dzienny limit 500 pism e-mail. Wróć jutro albo wydrukuj pisma.', 429)
      : null
  try {
    if (b.action === 'send') {
      const partyKey = clean(b.party_key, 300)
      if (!partyKey) return bad('Wybierz kontrahenta.')
      const channel = b.channel === 'print' ? 'print' : 'email'
      if (channel === 'email') {
        if (!email) return bad('Podaj adres e-mail kontrahenta.')
        const limited = await mailLimited()
        if (limited) return limited
      }
      return NextResponse.json({ row: await sendRequest(companyId!, { ...common, partyKey, channel }, actor) })
    }
    if (b.action === 'reply') {
      const partyKey = clean(b.party_key, 300)
      const partyName = clean(b.party_name, 200) ?? ''
      const partyNip = clean(b.party_nip, 20)?.replace(/\D/g, '') || null
      if (!partyKey && !partyName) return bad('Podaj nazwę kontrahenta.')
      if (!partyKey && partyNip && !isValidUaTaxId(partyNip)) return bad('Код ЄДРПОУ, РНОКПП або ІПН неправильний.')
      const side: TheirSide = b.side === 'they_owe' || b.side === 'we_owe' ? b.side : 'zero'
      const amount = side === 'zero' ? 0 : Number(b.amount)
      if (side !== 'zero' && !(amount > 0 && amount < 1e12)) return bad('Podaj kwotę z pisma kontrahenta.')
      if (b.send === true && !email) return bad('Podaj adres e-mail, na który wysłać odpowiedź.')
      const limited = b.send === true ? await mailLimited() : null
      if (limited) return limited
      const r = await replyToRequest(
        companyId!,
        { ...common, partyKey, partyName, partyNip, side, amount, note: clean(b.note, 600), send: b.send === true },
        actor,
      )
      return NextResponse.json(r)
    }
    return bad('Nieznana akcja')
  } catch (e) {
    return fail(e)
  }
}
