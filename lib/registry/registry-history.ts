import { createServiceRoleClient } from '@/lib/supabase/server'
import { logMailError } from '@/lib/email/log'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { withCompany } from '@/lib/company-link'
import { companyAccountants } from '@/lib/si-msk/accountant'
import {
  statusText,
  type RegistryChange,
  type RegistrySnapshot,
  type WatchedRegistry,
} from '@/lib/registry/registry-snapshot'

/** Historia zmian firm w rejestrach (VAT, CEIDG, KRS) i powiadomienia o nich. */

export type RegistrySource = WatchedRegistry | 'krs'

const baseUrl = () => (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')

/** Dopisuje wykrytą zmianę do historii (wpisów się nie nadpisuje). */
export async function saveRegistryChange(companyId: string, source: RegistrySource, changes: RegistryChange[]) {
  const { error } = await createServiceRoleClient()
    .from('company_registry_changes')
    .insert({ company_id: companyId, source, changes, important: changes.some(c => c.important) })
  if (error) throw new Error(error.message)
}

async function owners(companyId: string) {
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('users:user_id (id, name, email)')
    .eq('company_id', companyId)
    .in('role', ['company_owner', 'company_admin'])
  const out = new Map<string, { id: string; email: string | null; name: string | null }>()
  for (const r of (data ?? []) as unknown as {
    users: { id: string; email: string | null; name: string | null } | null
  }[])
    if (r.users) out.set(r.users.id, r.users)
  return [...out.values()]
}

/** Dzwonek i e-mail do księgowych firmy (gdy firma nie ma księgowej – do właściciela i administratora). */
export async function notifyCompanyPeople(
  companyId: string,
  m: { title: string; body: string; link: string; button: string; metadata: Record<string, unknown> },
) {
  const db = createServiceRoleClient()
  const accountants = await companyAccountants(db, companyId)
  const people = accountants.length ? accountants : await owners(companyId)
  if (!people.length) return { notified: 0, emails: 0 }
  const { error } = await db.from('client_notifications').insert(
    people.map(p => ({
      company_id: companyId,
      user_id: p.id,
      assigned_to: p.id,
      title: m.title,
      body: m.body,
      type: 'system',
      status: 'unread',
      metadata: { ...m.metadata, link: m.link },
    })),
  )
  if (error) console.error('[rejestry] dzwonek:', error.message)
  let emails = 0
  const to = [...new Set(people.map(p => p.email).filter((e): e is string => !!e))]
  if (to.length && emailConfigured()) {
    const r = await sendEmail({
      to,
      subject: m.title,
      text: m.body,
      html: notificationEmailHtml(m.title, m.body, {
        label: m.button,
        url: withCompany(`${baseUrl()}${m.link}`, companyId),
      }),
    })
    if ('error' in r) logMailError('[rejestry] e-mail:', r.error)
    else emails = to.length
  }
  return { notified: people.length, emails }
}

export async function notifyRegistryChange(
  company: { id: string; name: string },
  source: WatchedRegistry,
  changes: RegistryChange[],
) {
  const important = changes.some(c => c.important)
  const where = source === 'vat' ? 'wykazie podatników VAT' : 'CEIDG'
  const title = `${important ? 'Ważna zmiana' : 'Zmiana'} w ${where}: ${company.name}`
  const body = `W ${where} zmieniło się:\n${changes.map(c => `• ${c.text}`).join('\n')}\n\nHistoria zmian: Panel biura → AML (pranie pieniędzy) → „Karta AML” klienta. Sprawdź, czy trzeba poprawić dane firmy w MiSK (Edytuj dane) albo porozmawiać z klientem.`
  return notifyCompanyPeople(company.id, {
    title,
    body,
    link: `/companies/${company.id}`,
    button: 'Otwórz kartę firmy',
    metadata: { kind: 'registry_change', source, important, fields: changes.map(c => c.field) },
  })
}

export interface RegistryHistory {
  states: { source: WatchedRegistry; status: string; first_checked_at: string; checked_at: string }[]
  changes: { id: string; source: RegistrySource; changes: RegistryChange[]; important: boolean; detected_at: string }[]
}

/** Stan i cała historia zmian firmy do karty AML. */
export async function registryHistory(companyId: string): Promise<RegistryHistory> {
  const db = createServiceRoleClient()
  const [states, changes] = await Promise.all([
    db
      .from('company_registry_state')
      .select('source, snapshot, first_checked_at, checked_at')
      .eq('company_id', companyId)
      .order('source', { ascending: false }),
    db
      .from('company_registry_changes')
      .select('id, source, changes, important, detected_at')
      .eq('company_id', companyId)
      .order('detected_at', { ascending: false })
      .limit(1000),
  ])
  const error = states.error ?? changes.error
  if (error) throw new Error(error.message)
  return {
    states: (
      (states.data ?? []) as {
        source: WatchedRegistry
        snapshot: RegistrySnapshot
        first_checked_at: string
        checked_at: string
      }[]
    ).map(({ snapshot, ...s }) => ({ ...s, status: statusText(s.source, snapshot) })),
    changes: (changes.data ?? []) as RegistryHistory['changes'],
  }
}
