import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { accountantCompanyIds, jsonError, officeWriteBlocked, requireAccountantPanel } from '@/lib/auth/company-access'
import type { SessionUser } from '@/lib/session'
import { officeCompanies, inScope, type OfficeCompany } from '@/lib/office/server'
import { userMemberships } from '@/lib/office/time-server'
import { loadCash } from '@/lib/cash/cash-store'
import { fetchHomeRate } from '@/lib/invoicing/fx-rate'
import { detectCashFlags, effectiveRisk, recentMoves, type AmlFlag, type CardLike, type RiskLevel } from './core'
import { AML_COUNTRY, AML_T } from './texts'
import { todayInCountry } from '@/lib/today'

/**
 * AML w Panelu biura – dostęp i dane.
 * - klienci: firmy z Panelu biura (rola księgowej), bez firmy biura,
 * - wszystko (karta klienta, osoby, decyzje o transakcjach, historia, rejestr zgłoszeń, procedura, szkolenia) należy do
 *   biura i każdy odczyt i zapis idzie po `office_key`; drugie biuro klienta i sam klient tego nie widzą (audyt P3-01):
 *   `office_key` = id firmy biura albo `user:<id>`
 *   (księgowa bez osobnej firmy biura).
 */

export type Ok<T> = { error?: undefined } & T
type R<T> = Ok<T> | { error: NextResponse }

export interface AmlCtx {
  user: SessionUser
  scope: string[] | null
  officeKey: string
  officeId: string | null
  officeName: string
  clients: OfficeCompany[]
  /** Firmy, w których osoba ma rolę Księgowej (null = superadmin, wszystkie) */
  accountantOf: string[] | null
}

/** Role w firmie biura, które prowadzą dokumentację AML biura. */
export const AML_OFFICE_ROLES = ['company_owner', 'company_admin', 'accountant', 'accountant_admin']

/** `write`: trasa zapisuje – zawieszone biuro tylko przegląda. */
export async function amlContext(
  requestedOffice: string | null | undefined,
  opts: { write?: boolean } = {},
): Promise<R<{ ctx: AmlCtx }>> {
  const u = await requireAccountantPanel({ write: opts.write })
  if (u.error) return u
  const blocked = opts.write ? await officeWriteBlocked(u.user, requestedOffice) : null
  if (blocked) return { error: blocked }
  let officeId: string | null = null
  if (requestedOffice) {
    const memberships = await userMemberships(u.user.id)
    // Rejestr zgłoszeń GIIF, procedura i szkolenia biura: tylko Właściciel, Administrator i Księgowa w firmie biura –
    // Pracownik, Kadry, Fakturzysta czy „Tylko podgląd” nie mogą znać podejrzeń
    const member = memberships.some(m => m.company_id === requestedOffice && AML_OFFICE_ROLES.includes(m.role))
    if (!member && u.user.role !== 'super_admin') return { error: jsonError(403, AML_T.errors.forbidden) }
    officeId = requestedOffice
  }
  const all = await officeCompanies(u.scope).catch(() => [] as OfficeCompany[])
  let officeName = u.user.name || u.user.email || ''
  if (officeId) {
    const { data } = await createServiceRoleClient().from('companies').select('name').eq('id', officeId).maybeSingle()
    officeName = (data as { name?: string } | null)?.name ?? officeName
  }
  // Księgowa „sama u siebie” (Właściciel/Administrator, który dodał sobie rolę Księgowa) nie jest księgową tej firmy
  // dla AML: dokumentacja biura (podejrzenia, zgłoszenia do GIIF) nie może trafić do klienta.
  const accountantOf = u.user.role === 'super_admin' ? null : await independentAccountantCompanyIds(u.user.id)
  return {
    ctx: {
      user: u.user,
      scope: u.scope,
      officeKey: officeId ?? `user:${u.user.id}`,
      officeId,
      officeName,
      clients: all.filter(c => c.id !== officeId && (accountantOf === null || accountantOf.includes(c.id))),
      accountantOf,
    },
  }
}

/** Firmy, w których osoba jest księgową, bez tych, w których jest też Właścicielem albo Administratorem. */
export async function independentAccountantCompanyIds(userId: string): Promise<string[]> {
  const [ids, memberships] = await Promise.all([accountantCompanyIds(userId), userMemberships(userId)])
  const owned = new Set(
    memberships.filter(m => m.role === 'company_owner' || m.role === 'company_admin').map(m => m.company_id),
  )
  return ids.filter(id => !owned.has(id))
}

/**
 * Karta AML klienta tylko dla jego KSIĘGOWEJ (rola Księgowa w firmie klienta). Właściciel firmy z kontem typu biuro
 * nie może czytać ani zmieniać dokumentacji AML swojego biura – to byłoby ujawnienie podejrzeń klientowi (audyt E-1).
 */
export const clientAllowed = (ctx: AmlCtx, companyId: string | null | undefined) =>
  !!companyId &&
  inScope(ctx.scope, companyId) &&
  ctx.clients.some(c => c.id === companyId) &&
  (ctx.accountantOf === null || ctx.accountantOf.includes(companyId))

export async function logAml(
  ctx: AmlCtx,
  companyId: string | null,
  action: string,
  details: Record<string, unknown> = {},
) {
  await createServiceRoleClient()
    .from('aml_events')
    .insert({ office_key: ctx.officeKey, company_id: companyId, action, details, user_id: ctx.user.id })
    .then(
      () => undefined,
      () => undefined,
    )
}

export interface CardRow extends CardLike {
  company_id: string
  office_key: string | null
  client_type: 'company' | 'person'
  identified_by: string | null
  identification_method: string | null
  relationship_purpose: string | null
  relationship_start: string | null
  registry_discrepancy: boolean
  registry_note: string | null
  pep_found: boolean
  sanctions_found: boolean
  risk_answers: Record<string, boolean>
  risk_override_reason: string | null
  last_review_at: string | null
  notes: string | null
  updated_at: string
  updated_by: string | null
}

export const CARD_COLS =
  'company_id, office_key, client_type, identified_at, identified_by, identification_method, relationship_purpose, relationship_start, relationship_end, registry_checked_at, registry_discrepancy, registry_note, pep_checked_at, pep_found, sanctions_checked_at, sanctions_found, risk_answers, risk_level, risk_override, risk_override_reason, last_review_at, next_review_at, notes, updated_at, updated_by'

export const PERSON_COLS =
  'id, company_id, role, full_name, birth_date, citizenship, id_number, id_document, share_percent, control_type, pep'

/** Brak tabel (migracja jeszcze nie weszła) – czytelny komunikat zamiast błędu bazy. */
export const missingTables = (msg: string | undefined) =>
  !!msg && /aml_[a-z_]+/.test(msg) && /does not exist|schema cache|relation/i.test(msg)

// Transakcje gotówkowe klientów

export interface ClientFlags {
  company_id: string
  name: string
  risk: RiskLevel | null
  flags: AmlFlag[]
}

/** Próg i limit w walucie kraju (próg w EUR przeliczany po bieżącym kursie). */
export async function amlRules(today: string) {
  const conv = async (x: { amount: number; currency: string }) => {
    if (x.currency === AML_COUNTRY.homeCurrency)
      return { amount: x.amount, rate: null as null | { rate: number; date: string } }
    const r = await fetchHomeRate(x.currency, today)
    return { amount: Math.round(x.amount * r.rate * 100) / 100, rate: { rate: r.rate, date: r.date } }
  }
  const [th, lim] = await Promise.all([
    conv(AML_COUNTRY.threshold),
    AML_COUNTRY.paymentLimit ? conv(AML_COUNTRY.paymentLimit) : Promise.resolve(null),
  ])
  return { threshold: th.amount, paymentLimit: lim?.amount ?? null, linkedDays: AML_COUNTRY.linkedDays, rate: th.rate }
}

/** Ruchy gotówki klientów (Kasa) z 12 miesięcy → flagi AML. Klienci po kolei po 4 naraz. */
export async function scanClients(
  clients: { id: string; name: string; risk: RiskLevel | null }[],
  rules: { threshold: number; paymentLimit: number | null; linkedDays: number },
  today = todayInCountry(),
): Promise<{ results: ClientFlags[]; failed: number }> {
  const results: ClientFlags[] = []
  let failed = 0
  let i = 0
  const worker = async () => {
    while (i < clients.length) {
      const c = clients[i++]
      try {
        const cash = await loadCash(c.id)
        const moves = recentMoves(
          cash.moves.filter(m => !m.excluded && m.source !== 'opening' && m.source !== 'manual'),
          today,
        ).map(m => ({
          key: m.key,
          date: m.date,
          amount: m.amount,
          source: m.source,
          label: m.label,
          counterparty: m.counterparty ?? null,
          href: m.href,
        }))
        const flags = detectCashFlags(moves, rules)
        if (flags.length) results.push({ company_id: c.id, name: c.name, risk: c.risk, flags })
      } catch {
        failed++
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, clients.length) }, worker))
  results.sort((a, b) => a.name.localeCompare(b.name, AML_COUNTRY.locale))
  return { results, failed }
}

export const riskOf = (c: Pick<CardRow, 'risk_level' | 'risk_override'> | undefined) => (c ? effectiveRisk(c) : null)
