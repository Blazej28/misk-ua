import { createServiceRoleClient } from '@/lib/supabase/server'
import { strongestMembership } from '@/lib/auth/company-access'
import { canView, effectivePermissions } from '@/lib/team'
import { matchCompanyInText } from '@/lib/whatsapp/company-match'
import { isInvoiceRequest } from '@/lib/si-msk/invoice-request'
import { normalizeText } from '@/lib/intent-matcher'
import { APP_URL } from '@/lib/si-msk/scope'
import { buildTaxAnswer, detectTaxIntent, monthRange, todayIn, type TaxIntent, type TaxRow } from './tax-intent-core'
import { TAX_LOCALE } from './tax-locale'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { withEffectiveDue } from '@/lib/tax/due-dates'

/** Firma osoby z rolą i uprawnieniami (jak w WhatsAppie i Dostępach firmy). */
export interface TaxMember {
  id: string
  name: string
  role: string
  permissions: readonly string[]
}

const OWNER_ROLES = ['company_owner', 'company_admin']
const MAX_COMPANIES = 40

/** Rozpoznanie bez zapytań do bazy – do szybkiego sprawdzenia w czacie i routerze WhatsApp. */
export function taxIntentOf(question: string): TaxIntent | null {
  if (isInvoiceRequest(normalizeText(question))) return null
  return detectTaxIntent(question, TAX_LOCALE, todayIn(TAX_LOCALE.timeZone))
}

/**
 * Firmy, których dotyczy pytanie:
 * - nazwa firmy w pytaniu → ta firma,
 * - „we wszystkich firmach” → wszystkie firmy z dostępem do finansów,
 * - właściciel / administrator kilku firm bez nazwy firmy → zestawienie jego firm i suma,
 * - księgowa (biuro z wieloma klientami) → bieżąca firma.
 */
export function pickTaxCompanies(
  question: string,
  intent: TaxIntent,
  companies: TaxMember[],
  currentCompanyId: string | null,
  senderName?: string | null,
): { targets: TaxMember[] } | { error: 'none' | 'no_access'; company?: string } {
  if (!companies.length) return { error: 'none' }
  const eligible = companies.filter(c => c.role !== 'employee' && canView(c.role, [...c.permissions], 'finance'))
  const named = matchCompanyInText(question, companies, [senderName])
  if (named)
    return eligible.some(c => c.id === named.id) ? { targets: [named] } : { error: 'no_access', company: named.name }
  if (!eligible.length) return { error: 'no_access' }
  if (intent.allCompanies) return { targets: eligible.slice(0, MAX_COMPANIES) }
  const current = eligible.find(c => c.id === currentCompanyId) ?? null
  if (current && !OWNER_ROLES.includes(current.role)) return { targets: [current] }
  const owned = eligible.filter(c => OWNER_ROLES.includes(c.role))
  if (owned.length > 1) return { targets: owned.slice(0, MAX_COMPANIES) }
  return { targets: [current ?? owned[0] ?? eligible[0]] }
}

/**
 * Odpowiedź na pytanie o podatki / składki z tabeli tax_obligations albo null, gdy to nie takie pytanie.
 * Panel (czat MiSKa) i WhatsApp używają tej samej funkcji.
 */
export async function answerTaxQuestion(opts: {
  question: string
  channel: 'app' | 'whatsapp'
  companies: TaxMember[]
  currentCompanyId: string | null
  senderName?: string | null
  isSuperAdmin?: boolean
}): Promise<{ text: string; missing: boolean; intent: TaxIntent; companyIds: string[] } | null> {
  const intent = taxIntentOf(opts.question)
  if (!intent) return null
  const t = TAX_LOCALE.texts
  const picked = pickTaxCompanies(opts.question, intent, opts.companies, opts.currentCompanyId, opts.senderName)
  if ('error' in picked) {
    const text =
      picked.error === 'none' ? t.noCompanies : picked.company ? t.noAccessCompany(picked.company) : t.noAccess
    return { text, missing: false, intent, companyIds: [] }
  }
  const today = todayIn(TAX_LOCALE.timeZone)
  const { from, to } = monthRange(intent, today)
  const ids = picked.targets.map(c => c.id)
  const supabase = createServiceRoleClient()
  // Wszystkie strony: Supabase oddaje najwyżej 1000 wierszy, a przy sortowaniu od najstarszego terminu ucięcie
  // gubiło najnowsze (nieopłacone) rozliczenia – przy kilkunastu firmach MiSKa pisała „nic nie czeka na zapłatę”.
  let data: TaxRow[]
  try {
    data = await fetchAll<TaxRow>((a, b) =>
      supabase
        .from('tax_obligations')
        .select('company_id, tax_type, month, amount, paid_amount, due_date, status, approved, sent_at')
        .in('company_id', ids)
        .gte('month', from)
        .lte('month', `${to}-99`)
        .order('due_date')
        .order('id')
        .range(a, b),
    )
  } catch (e) {
    console.error('[si-msk/tax-answer] tax_obligations:', (e as { code?: string }).code)
    return { text: t.loadError, missing: true, intent, companyIds: ids }
  }
  const res = buildTaxAnswer({
    intent,
    locale: TAX_LOCALE,
    today,
    companies: picked.targets.map(c => ({ id: c.id, name: c.name })),
    rows: withEffectiveDue(data),
    // Szkice księgowej (jeszcze nieprzekazane klientowi) z kwotą widzi tylko księgowa i superadmin
    showDraftAmounts: !!opts.isSuperAdmin || picked.targets.every(c => c.role === 'accountant'),
    channel: opts.channel,
    question: opts.question,
    appUrl: APP_URL,
  })
  return { ...res, intent, companyIds: ids }
}

/** Firmy zalogowanej osoby z rolami (do czatu w panelu). Superadmin bez członkostwa: tylko bieżąca firma. */
export async function memberCompanies(
  userId: string,
  current: { id: string; name: string } | null,
  isSuperAdmin: boolean,
): Promise<TaxMember[]> {
  const supabase = createServiceRoleClient()
  const { data: cu } = await supabase
    .from('company_users')
    .select('company_id, role, permissions')
    .eq('user_id', userId)
  const ids = [...new Set((cu ?? []).map(r => r.company_id as string))]
  const { data: comps } = ids.length
    ? await supabase.from('companies').select('id, name').in('id', ids).is('deleted_at', null)
    : { data: [] as { id: string; name: string }[] }
  const out: TaxMember[] = (comps ?? []).map(c => {
    const m = strongestMembership(
      (cu ?? []).filter(r => r.company_id === c.id) as { role: string; permissions: string[] | null }[],
    )
    const role = m?.role || 'viewer'
    return { id: c.id as string, name: c.name as string, role, permissions: effectivePermissions(role, m?.permissions) }
  })
  if (isSuperAdmin && current && !out.some(c => c.id === current.id))
    out.push({ id: current.id, name: current.name, role: 'super_admin', permissions: ['finance'] })
  return out
}
