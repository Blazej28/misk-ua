import { createServiceRoleClient } from '@/lib/supabase/server'
import { emailConfigured, sendEmail, textToHtml } from '@/lib/email/send'
import { effectivePermissions } from '@/lib/team'
import { daysUntil, todayInPoland } from '@/lib/insurance/reminders'

/**
 * Przypomnienia o kończącej się umowie zlecenia (kartoteka list obecności): 30 i 7 dni przed końcem.
 * Wołane z codziennego crona. Każde przypomnienie idzie raz: dzwonek w aplikacji i e-mail do osób
 * z uprawnieniem „hr”. Zmiana daty końca umowy zeruje znaczniki (PATCH kartoteki).
 */
import { CONTRACT_REMINDER_DAYS } from './reminder-days'
import { companiesWithModuleDisabled } from '@/lib/modules/server'
import { contractLabel } from '@/lib/hr/contract-types'
import { MEDICAL_REMINDER_DAYS, dueMedicalReminder, medicalReminderMessage } from './medical'
import { dueSignatureReminder, signatureReminderMessage } from '@/lib/hr/contracts/sign'
import { LEGAL_REMINDER_DAYS, dueLegalReminder, legalDeadline, legalReminderMessage } from '@/lib/hr/legalization/assess'
import { withCompany } from '@/lib/company-link'
import { EXPIRY_REMINDER_DAYS, dueExpiryReminder, expiryReminderMessage } from '@/lib/hr/documents/kinds'
import { EXPIRY_COLS, LEGAL_COLS, MEDICAL_COLS, tierStamp } from '@/lib/hr/documents/tiers'
import { EXTRA_KINDS } from '@/lib/hr/documents/kinds'
import {
  IMPLICIT_MEDICAL_CONTRACTS,
  digestDue,
  inScope,
  problemKey,
  workerCompliance,
  type ComplianceDoc,
  type ComplianceWorker,
  type RequirementRow,
} from '@/lib/hr/documents/compliance'
import { DT } from '@/lib/hr/documents/docs-texts'
export { CONTRACT_REMINDER_DAYS }

export function dueContractReminder(
  w: { contract_end: string | null; contract_reminder_month_sent_at?: string | null; contract_reminder_week_sent_at?: string | null },
  today: string,
): 'month' | 'week' | null {
  if (!w.contract_end) return null
  const d = daysUntil(w.contract_end, today)
  if (d < 0) return null
  if (d <= CONTRACT_REMINDER_DAYS.week) return w.contract_reminder_week_sent_at ? null : 'week'
  if (d <= CONTRACT_REMINDER_DAYS.month) return w.contract_reminder_month_sent_at ? null : 'month'
  return null
}

export function contractReminderMessage(
  w: { first_name: string; last_name: string; contract_number?: string | null; contract_end: string; contract_type?: string | null },
  today: string,
) {
  const d = daysUntil(w.contract_end, today)
  const when = d === 0 ? 'dziś' : d === 1 ? 'jutro' : `za ${d} dni`
  const end = w.contract_end.split('-').reverse().join('.')
  const who = `${w.first_name} ${w.last_name}`
  return {
    title: `Umowa kończy się ${when}: ${who}`,
    body: `${contractLabel(w.contract_type)}${w.contract_number ? ` nr ${w.contract_number}` : ''} z ${who} kończy się ${end} (${when}). Przedłuż umowę albo przygotuj nową.`,
  }
}

async function hrEmails(companyId: string): Promise<string[]> {
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('company_users').select('role, permissions, users:user_id (email)').eq('company_id', companyId)
  const emails = new Set<string>()
  for (const r of (data ?? []) as unknown as { role: string; permissions: string[] | null; users: { email: string } | null }[]) {
    if (r.users?.email && effectivePermissions(r.role, r.permissions).includes('hr')) emails.add(r.users.email)
  }
  return [...emails]
}

export async function runContractReminders(deadline?: number, today = todayInPoland()) {
  const supabase = createServiceRoleClient()
  const limit = new Date(Date.parse(today + 'T12:00:00Z') + CONTRACT_REMINDER_DAYS.month * 86_400_000).toISOString().slice(0, 10)
  const { data, error } = await supabase
    .from('attendance_workers')
    .select('id, company_id, first_name, last_name, contract_type, contract_number, contract_end, contract_reminder_month_sent_at, contract_reminder_week_sent_at')
    .eq('active', true)
    .gte('contract_end', today)
    .lte('contract_end', limit)
    .limit(500)
  if (error) throw new Error(error.message)
  const out = { checked: (data ?? []).length, sent: 0, emailed: 0 }
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
  const emailCache = new Map<string, string[]>()
  const moduleOff = await companiesWithModuleDisabled([...new Set((data ?? []).map(r => r.company_id as string))], 'hr')
  for (const w of data ?? []) {
    if (deadline && Date.now() > deadline) break
    if (moduleOff.has(w.company_id as string)) continue
    const kind = dueContractReminder(w, today)
    if (!kind) continue
    const { title, body } = contractReminderMessage(w as { first_name: string; last_name: string; contract_number: string | null; contract_end: string; contract_type: string }, today)
    const link = `/hr/attendance?tab=workers&edit=${w.id}`
    const { error: insErr } = await supabase.from('client_notifications').insert({
      company_id: w.company_id,
      title,
      body,
      type: 'contract_reminder',
      status: 'unread',
      metadata: { worker_id: w.id, end_date: w.contract_end, kind, link },
    })
    if (insErr) {
      console.error('[contract-reminders] insert failed:', insErr.message)
      continue
    }
    const now = new Date().toISOString()
    const stamp =
      kind === 'week'
        ? { contract_reminder_week_sent_at: now, contract_reminder_month_sent_at: w.contract_reminder_month_sent_at ?? now }
        : { contract_reminder_month_sent_at: now }
    await supabase.from('attendance_workers').update(stamp).eq('id', w.id)
    out.sent++
    if (emailConfigured()) {
      if (!emailCache.has(w.company_id)) emailCache.set(w.company_id, await hrEmails(w.company_id))
      const to = emailCache.get(w.company_id) ?? []
      if (to.length) {
        const res = await sendEmail({ to, subject: title, text: body, html: textToHtml(body, { label: 'Otwórz kartotekę', url: withCompany(`${baseUrl}${link}`, w.company_id) }) })
        if ('error' in res) console.error('[contract-reminders] email failed:', res.error)
        else out.emailed++
      }
    }
  }
  return out
}

/** Przypomnienia o kończącej się ważności badań lekarskich: 30, 14 i 7 dni przed, dzwonek + e-mail do osób z „hr”. */
export async function runMedicalReminders(deadline?: number, today = todayInPoland()) {
  const supabase = createServiceRoleClient()
  const limit = new Date(Date.parse(today + 'T12:00:00Z') + MEDICAL_REMINDER_DAYS.month * 86_400_000).toISOString().slice(0, 10)
  const { data, error } = await supabase
    .from('attendance_workers')
    .select('id, company_id, first_name, last_name, medical_exam_valid_until, medical_reminder_month_sent_at, medical_reminder_2w_sent_at, medical_reminder_week_sent_at')
    .eq('active', true)
    .gte('medical_exam_valid_until', today)
    .lte('medical_exam_valid_until', limit)
    .limit(500)
  if (error) throw new Error(error.message)
  const out = { checked: (data ?? []).length, sent: 0, emailed: 0 }
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
  const emailCache = new Map<string, string[]>()
  const moduleOff = await companiesWithModuleDisabled([...new Set((data ?? []).map(r => r.company_id as string))], 'hr')
  for (const w of data ?? []) {
    if (deadline && Date.now() > deadline) break
    if (moduleOff.has(w.company_id as string)) continue
    const kind = dueMedicalReminder(w, today)
    if (!kind) continue
    const { title, body } = medicalReminderMessage(w as { first_name: string; last_name: string; medical_exam_valid_until: string }, today)
    const link = `/hr/attendance?tab=workers&edit=${w.id}`
    const { error: insErr } = await supabase.from('client_notifications').insert({
      company_id: w.company_id,
      title,
      body,
      type: 'medical_reminder',
      status: 'unread',
      metadata: { worker_id: w.id, valid_until: w.medical_exam_valid_until, kind, link },
    })
    if (insErr) {
      console.error('[medical-reminders] insert failed:', insErr.message)
      continue
    }
    const now = new Date().toISOString()
    const stamp = tierStamp(kind, { month: w.medical_reminder_month_sent_at, two_weeks: w.medical_reminder_2w_sent_at, week: w.medical_reminder_week_sent_at }, MEDICAL_COLS, now)
    await supabase.from('attendance_workers').update(stamp).eq('id', w.id)
    out.sent++
    if (emailConfigured()) {
      if (!emailCache.has(w.company_id)) emailCache.set(w.company_id, await hrEmails(w.company_id))
      const to = emailCache.get(w.company_id) ?? []
      if (to.length) {
        const res = await sendEmail({ to, subject: title, text: body, html: textToHtml(body, { label: 'Otwórz kartotekę', url: withCompany(`${baseUrl}${link}`, w.company_id) }) })
        if ('error' in res) console.error('[medical-reminders] email failed:', res.error)
        else out.emailed++
      }
    }
  }
  return out
}

/**
 * Przypomnienia o końcu legalnego pobytu lub prawa do pracy cudzoziemca (kartoteka): 30, 14 i 7 dni przed
 * najbliższą z dat, dzwonek (typ „contract_reminder”, obszar Kadry) + e-mail do osób z „hr”.
 */
export async function runLegalReminders(deadline?: number, today = todayInPoland()) {
  const supabase = createServiceRoleClient()
  const limit = new Date(Date.parse(today + 'T12:00:00Z') + LEGAL_REMINDER_DAYS.month * 86_400_000).toISOString().slice(0, 10)
  const { data, error } = await supabase
    .from('attendance_workers')
    .select('id, company_id, first_name, last_name, citizenship, stay_basis, stay_valid_until, work_basis, work_valid_until, legal_reminder_month_sent_at, legal_reminder_2w_sent_at, legal_reminder_week_sent_at')
    .eq('active', true)
    .or(
      `and(stay_valid_until.gte.${today},stay_valid_until.lte.${limit}),and(work_valid_until.gte.${today},work_valid_until.lte.${limit})`,
    )
    .limit(500)
  if (error) throw new Error(error.message)
  const out = { checked: (data ?? []).length, sent: 0, emailed: 0 }
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
  const emailCache = new Map<string, string[]>()
  const ids = [...new Set((data ?? []).map(r => r.company_id as string))]
  const [hrOff, legalOff] = await Promise.all([companiesWithModuleDisabled(ids, 'hr'), companiesWithModuleDisabled(ids, 'legalization')])
  for (const w of data ?? []) {
    if (deadline && Date.now() > deadline) break
    if (hrOff.has(w.company_id as string) || legalOff.has(w.company_id as string)) continue
    const row = { ...w, active: true }
    const kind = dueLegalReminder(row, today)
    if (!kind) continue
    const { title, body } = legalReminderMessage(row, today)
    const link = `/hr/attendance?tab=workers&edit=${w.id}`
    const { error: insErr } = await supabase.from('client_notifications').insert({
      company_id: w.company_id,
      title,
      body,
      type: 'contract_reminder',
      status: 'unread',
      metadata: { worker_id: w.id, kind: `legalization_${kind}`, valid_until: legalDeadline(row)?.date, link },
    })
    if (insErr) {
      console.error('[legal-reminders] insert failed:', insErr.message)
      continue
    }
    const now = new Date().toISOString()
    const stamp = tierStamp(kind, { month: w.legal_reminder_month_sent_at, two_weeks: w.legal_reminder_2w_sent_at, week: w.legal_reminder_week_sent_at }, LEGAL_COLS, now)
    await supabase.from('attendance_workers').update(stamp).eq('id', w.id)
    out.sent++
    if (emailConfigured()) {
      if (!emailCache.has(w.company_id)) emailCache.set(w.company_id, await hrEmails(w.company_id))
      const to = emailCache.get(w.company_id) ?? []
      if (to.length) {
        const res = await sendEmail({ to, subject: title, text: body, html: textToHtml(body, { label: 'Otwórz kartotekę', url: withCompany(`${baseUrl}${link}`, w.company_id) }) })
        if ('error' in res) console.error('[legal-reminders] email failed:', res.error)
        else out.emailed++
      }
    }
  }
  return out
}

/**
 * Przypomnienia o podpisie umów: co 3 dni, dopóki umowa jest „do podpisu” albo „podpisana, bez skanu”.
 * Jedno zbiorcze powiadomienie na firmę (dzwonek + e-mail do osób z „hr”).
 */
export async function runSignatureReminders(deadline?: number, now = Date.now()) {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('attendance_workers')
    .select('id, company_id, first_name, last_name, contract_sign_status, contract_sign_since, contract_sign_reminder_sent_at')
    .eq('active', true)
    .in('contract_sign_status', ['to_sign', 'signed'])
    .order('last_name')
    .limit(1000)
  if (error) throw new Error(error.message)
  const out = { checked: (data ?? []).length, sent: 0, emailed: 0 }
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
  const moduleOff = await companiesWithModuleDisabled([...new Set((data ?? []).map(r => r.company_id as string))], 'hr')
  const byCompany = new Map<string, NonNullable<typeof data>>()
  for (const w of data ?? []) {
    if (moduleOff.has(w.company_id as string)) continue
    byCompany.set(w.company_id as string, [...(byCompany.get(w.company_id as string) ?? []), w])
  }
  for (const [companyId, people] of byCompany) {
    if (deadline && Date.now() > deadline) break
    // przypominamy, gdy choć jedna umowa „dojrzała”; w treści są wszystkie czekające
    if (!people.some(w => dueSignatureReminder(w, now))) continue
    const { title, body } = signatureReminderMessage(people)
    const link = '/hr/contracts?sign=pending'
    const { error: insErr } = await supabase.from('client_notifications').insert({
      company_id: companyId,
      title,
      body,
      type: 'contract_reminder',
      status: 'unread',
      metadata: { kind: 'signature', worker_ids: people.map(p => p.id), link },
    })
    if (insErr) {
      console.error('[signature-reminders] insert failed:', insErr.message)
      continue
    }
    await supabase
      .from('attendance_workers')
      .update({ contract_sign_reminder_sent_at: new Date(now).toISOString() })
      .in('id', people.map(p => p.id))
    out.sent++
    if (emailConfigured()) {
      const to = await hrEmails(companyId)
      if (to.length) {
        const res = await sendEmail({ to, subject: title, text: body, html: textToHtml(body, { label: 'Otwórz umowy', url: withCompany(`${baseUrl}${link}`, companyId) }) })
        if ('error' in res) console.error('[signature-reminders] email failed:', res.error)
        else out.emailed++
      }
    }
  }
  return out
}

/**
 * Przypomnienia o wygasających dokumentach dodatkowych z kartoteki (badania wysokościowe, uprawnienia,
 * certyfikaty, szkolenia, paszport…): 30, 14 i 7 dni przed „ważny do”, dzwonek + e-mail do osób z „hr”.
 * Badania lekarskie, karta pobytu i zezwolenie na pracę mają przypomnienia z kartoteki osoby, więc tu ich nie ma.
 */
export async function runDocumentExpiryReminders(deadline?: number, today = todayInPoland()) {
  const supabase = createServiceRoleClient()
  const limit = new Date(Date.parse(today + 'T12:00:00Z') + EXPIRY_REMINDER_DAYS.month * 86_400_000).toISOString().slice(0, 10)
  const { data, error } = await supabase
    .from('attendance_worker_documents')
    .select(
      'id, company_id, worker_id, kind, name, title, doc_number, valid_until, replaced_by, review_status, expiry_reminder_month_sent_at, expiry_reminder_2w_sent_at, expiry_reminder_week_sent_at, worker:attendance_workers(first_name, last_name, active)',
    )
    .is('replaced_by', null)
    .gte('valid_until', today)
    .lte('valid_until', limit)
    .limit(1000)
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as unknown as (Parameters<typeof dueExpiryReminder>[0] & {
    id: string
    company_id: string
    worker_id: string
    name: string
    title: string | null
    doc_number: string | null
    valid_until: string
    worker: { first_name: string; last_name: string; active: boolean } | null
  })[]
  const out = { checked: rows.length, sent: 0, emailed: 0 }
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
  const emailCache = new Map<string, string[]>()
  const moduleOff = await companiesWithModuleDisabled([...new Set(rows.map(r => r.company_id))], 'hr')
  for (const d of rows) {
    if (deadline && Date.now() > deadline) break
    if (moduleOff.has(d.company_id) || !d.worker?.active) continue
    const kind = dueExpiryReminder(d, today)
    if (!kind) continue
    const { title, body } = expiryReminderMessage(d, `${d.worker.first_name} ${d.worker.last_name}`, today)
    const link = `/hr/attendance?tab=workers&edit=${d.worker_id}`
    const { error: insErr } = await supabase.from('client_notifications').insert({
      company_id: d.company_id,
      title,
      body,
      type: 'medical_reminder',
      status: 'unread',
      metadata: { worker_id: d.worker_id, document_id: d.id, valid_until: d.valid_until, kind: `document_${kind}`, link },
    })
    if (insErr) {
      console.error('[document-expiry] insert failed:', insErr.message)
      continue
    }
    const now = new Date().toISOString()
    const stamp = tierStamp(kind, { month: d.expiry_reminder_month_sent_at, two_weeks: d.expiry_reminder_2w_sent_at, week: d.expiry_reminder_week_sent_at }, EXPIRY_COLS, now)
    await supabase.from('attendance_worker_documents').update(stamp).eq('id', d.id)
    out.sent++
    if (emailConfigured()) {
      if (!emailCache.has(d.company_id)) emailCache.set(d.company_id, await hrEmails(d.company_id))
      const to = emailCache.get(d.company_id) ?? []
      if (to.length) {
        const res = await sendEmail({ to, subject: title, text: body, html: textToHtml(body, { label: 'Otwórz kartotekę', url: withCompany(`${baseUrl}${link}`, d.company_id) }) })
        if ('error' in res) console.error('[document-expiry] email failed:', res.error)
        else out.emailed++
      }
    }
  }
  return out
}

/**
 * Brakujące i przeterminowane dokumenty pracowników (Kadry → Dokumentacja BHP i badania): jedno zbiorcze
 * powiadomienie na firmę (dzwonek, push i e-mail do osób z „hr”), gdy pojawi się nowy brak albo
 * przeterminowany dokument, a bez zmian – przypomnienie co 7 dni, dopóki problem nie zniknie.
 * Firmy bez wymagań stanowisk i bez umów o pracę są pomijane (nie ma czego pilnować).
 */
export async function runMissingDocumentsDigest(deadline?: number, today = todayInPoland()) {
  const supabase = createServiceRoleClient()
  const [{ data: reqs, error: reqErr }, { data: employed }] = await Promise.all([
    supabase.from('hr_required_documents').select('id, company_id, position, kind, title').limit(20000),
    supabase.from('attendance_workers').select('company_id').eq('active', true).is('archived_at', null).in('contract_type', IMPLICIT_MEDICAL_CONTRACTS).limit(20000),
  ])
  if (reqErr) return { skipped: 'brak tabeli hr_required_documents' }
  const companyIds = [...new Set([...(reqs ?? []).map(r => r.company_id as string), ...(employed ?? []).map(r => r.company_id as string)])]
  const out = { companies: companyIds.length, sent: 0, emailed: 0 }
  if (!companyIds.length) return out
  const moduleOff = await companiesWithModuleDisabled(companyIds, 'hr')
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
  const link = '/hr/dokumentacja?filter=problems'
  for (const companyId of companyIds) {
    if (deadline && Date.now() > deadline) break
    if (moduleOff.has(companyId)) continue
    const [{ data: workers }, { data: docs }, { data: last }] = await Promise.all([
      supabase
        .from('attendance_workers')
        .select('id, first_name, last_name, position, contract_type, active, archived_at, medical_exam_valid_until')
        .eq('company_id', companyId)
        .eq('active', true)
        .limit(3000),
      supabase
        .from('attendance_worker_documents')
        .select('id, worker_id, kind, title, valid_until, replaced_by, review_status')
        .eq('company_id', companyId)
        .in('kind', EXTRA_KINDS)
        .is('replaced_by', null)
        .limit(10000),
      supabase
        .from('client_notifications')
        .select('metadata, created_at')
        .eq('company_id', companyId)
        .eq('metadata->>kind', 'hr_docs_digest')
        .order('created_at', { ascending: false })
        .limit(1),
    ])
    const companyReqs = ((reqs ?? []) as (RequirementRow & { company_id: string })[]).filter(r => r.company_id === companyId)
    const rows = ((workers ?? []) as ComplianceWorker[])
      .filter(inScope)
      .map(w => ({ worker: w, ...workerCompliance(w, (docs ?? []) as ComplianceDoc[], companyReqs, today) }))
    const key = problemKey(rows)
    const prev = last?.[0] ? { key: ((last[0].metadata as { key?: string } | null)?.key ?? null) as string | null, created_at: last[0].created_at as string } : null
    if (!digestDue(key, prev)) continue
    const bad = rows.filter(r => r.counts.missing + r.counts.expired > 0)
    const { title, body, button } = DT.digest({
      missing: bad.reduce((n, r) => n + r.counts.missing, 0),
      expired: bad.reduce((n, r) => n + r.counts.expired, 0),
      people: bad.map(r => `${r.worker.first_name} ${r.worker.last_name}`),
    })
    const { error: insErr } = await supabase.from('client_notifications').insert({
      company_id: companyId,
      title,
      body,
      type: 'medical_reminder',
      status: 'unread',
      metadata: { kind: 'hr_docs_digest', key, link, worker_ids: bad.map(r => r.worker.id) },
    })
    if (insErr) {
      console.error('[hr-docs-digest] insert failed:', insErr.message)
      continue
    }
    out.sent++
    const people = await hrUsers(companyId)
    const { sendPushToUser } = await import('@/lib/push/send')
    await Promise.all(people.map(u => sendPushToUser(u.id, { title: title.slice(0, 120), body: body.slice(0, 200), url: link, companyId, tag: `hr-docs-${companyId}` }).catch(() => 0)))
    if (emailConfigured() && people.length) {
      const res = await sendEmail({
        to: [...new Set(people.map(u => u.email).filter(Boolean))],
        subject: title,
        text: body,
        html: textToHtml(body, { label: button, url: withCompany(`${baseUrl}${link}`, companyId) }),
      })
      if ('error' in res) console.error('[hr-docs-digest] email failed:', res.error)
      else out.emailed++
    }
  }
  return out
}

async function hrUsers(companyId: string): Promise<{ id: string; email: string }[]> {
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('company_users').select('user_id, role, permissions, users:user_id (email)').eq('company_id', companyId)
  const out = new Map<string, string>()
  for (const r of (data ?? []) as unknown as { user_id: string; role: string; permissions: string[] | null; users: { email: string } | null }[]) {
    if (effectivePermissions(r.role, r.permissions).includes('hr')) out.set(r.user_id, r.users?.email ?? '')
  }
  return [...out].map(([id, email]) => ({ id, email }))
}
