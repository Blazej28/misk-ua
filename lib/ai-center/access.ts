import { canAccessCompany, narrowPanelScope, type CompanyAccess } from '@/lib/auth/company-access'
import { ANSWER_CATEGORIES } from '@/lib/si-msk/answer-quality-core'

/**
 * Centrum AI: księgowa, której właściciel odebrał Kadry albo Rachunki bankowe, nie czyta tych tematów w pytaniach do
 * MiSKi (audyt P5-01). Rozmowy WhatsApp nie mają kategorii, więc całą rozmowę widzi tylko księgowa z obydwoma dostępami.
 */
export interface AiCenterLimits {
  hr: ReadonlySet<string>
  bank: ReadonlySet<string>
}

/** Dostęp do Kadr i banku w firmach księgowej; null = bez ograniczeń (superadmin). */
export async function aiCenterLimits(userId: string, scope: string[] | null): Promise<AiCenterLimits | null> {
  if (!scope) return null
  const [hr, bank] = await Promise.all([
    narrowPanelScope(userId, scope, { permission: 'hr' }),
    narrowPanelScope(userId, scope, { permission: 'bank' }),
  ])
  return { hr: new Set(hr), bank: new Set(bank) }
}

/**
 * Kategorie widoczne w firmie; null = wszystkie. Pytanie bez kategorii, „inne” i polecenie mogą dotyczyć płac albo salda,
 * więc przy ograniczeniu widać je tylko wtedy, gdy klient sam przekazał pytanie księgowej (`forwarded`).
 */
function visibleCategories(l: AiCenterLimits, companyId: string, forwarded: boolean): string[] | null {
  const hr = l.hr.has(companyId)
  const bank = l.bank.has(companyId)
  if (hr && bank) return null
  return ANSWER_CATEGORIES.filter(
    c => (c !== 'hr' || hr) && (c !== 'bank' || bank) && (forwarded || (c !== 'other' && c !== 'command')),
  )
}

export function seesAnswer(
  l: AiCenterLimits | null,
  row: { company_id: string | null; category?: string | null; forwarded_at?: string | null },
): boolean {
  if (!l) return true
  const cats = visibleCategories(l, String(row.company_id), !!row.forwarded_at)
  return !cats || cats.includes(row.category ?? '')
}

/** Ten sam warunek jako filtr PostgREST `or`; null = nic nie trzeba filtrować. */
export function answersOr(l: AiCenterLimits | null, companies: string[] | null, forwarded = false): string | null {
  if (!l || !companies) return null
  const groups = new Map<string, string[]>()
  for (const c of companies) {
    const key = visibleCategories(l, c, forwarded)?.join(',') ?? ''
    groups.set(key, [...(groups.get(key) ?? []), `"${c.replace(/["\\]/g, '')}"`])
  }
  if (![...groups.keys()].some(Boolean)) return null
  return [...groups]
    .map(([cats, ids]) =>
      cats ? `and(company_id.in.(${ids.join(',')}),category.in.(${cats}))` : `company_id.in.(${ids.join(',')})`,
    )
    .join(',')
}

/** Firmy, w których księgowa może czytać rozmowy WhatsApp klientów w Centrum AI. */
export async function conversationCompanies(userId: string, scope: string[]): Promise<string[]> {
  const l = await aiCenterLimits(userId, scope)
  return scope.filter(c => l!.hr.has(c) && l!.bank.has(c))
}

export async function canReadConversations(user: { id: string; role?: string | null }, companyId: string) {
  const [hr, bank] = await Promise.all([
    canAccessCompany(user, companyId, { permission: 'hr' }),
    canAccessCompany(user, companyId, { permission: 'bank' }),
  ])
  return hr && bank
}

export function readsConversations(a: CompanyAccess): boolean {
  return a.isSuperAdmin || (a.permissions.includes('hr') && a.permissions.includes('bank'))
}

export const CONVERSATIONS_DENIED =
  'Rozmowy WhatsApp klienta widzi księgowa z dostępem do Kadr i Rachunków bankowych. Dostęp nadaje właściciel firmy.'
