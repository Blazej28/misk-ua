import { createServiceRoleClient } from '@/lib/supabase/server'
import { logMailError } from '@/lib/email/log'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { KIND_LABELS } from './kinds'
import { withCompany } from '@/lib/company-link'

/**
 * Ważne pismo w kartotece pracownika (np. zajęcie komornicze, wypowiedzenie, L4): dzwonek w aplikacji firmy
 * (widzą go właściciel i księgowa) oraz e-mail do księgowych firmy, żeby nie przegapiły terminu ani potrąceń.
 */
export async function notifyImportantDocument(opts: {
  companyId: string
  documentId: string
  workerName: string
  kind: string
  summary: string | null
  actions: string[]
  deadline: string | null
}) {
  const supabase = createServiceRoleClient()
  const label = KIND_LABELS[opts.kind] ?? 'Dokument'
  const due = opts.deadline ? ` Termin: ${opts.deadline.split('-').reverse().join('.')}.` : ''
  const title = `${label}: ${opts.workerName}`
  const body = [
    `W kartotece pracownika ${opts.workerName} dodano dokument: ${label.toLowerCase()}.${due}`,
    opts.summary ?? '',
    opts.actions.length ? 'Co zrobić:\n' + opts.actions.map(a => `• ${a}`).join('\n') : '',
  ]
    .filter(Boolean)
    .join('\n')
  const link = `/hr/documents?doc=${opts.documentId}`
  const { error } = await supabase.from('client_notifications').insert({
    company_id: opts.companyId,
    title,
    body,
    type: 'document_received',
    status: 'unread',
    metadata: { kind: 'hr_document', document_id: opts.documentId, deadline: opts.deadline, link },
  })
  if (error) console.error('[hr-documents] powiadomienie:', error.message)
  if (!emailConfigured()) return
  const { data } = await supabase
    .from('company_users')
    .select('role, users:user_id (email)')
    .eq('company_id', opts.companyId)
    .in('role', ['accountant', 'accountant_admin'])
  const to = [
    ...new Set(
      ((data ?? []) as unknown as { users: { email: string } | null }[])
        .map(r => r.users?.email)
        .filter((e): e is string => !!e),
    ),
  ]
  if (!to.length) return
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
  const res = await sendEmail({
    to,
    subject: title,
    text: body,
    html: notificationEmailHtml(title, body, {
      label: 'Otwórz dokument',
      url: withCompany(`${baseUrl}${link}`, opts.companyId),
    }),
  })
  if ('error' in res) logMailError('[hr-documents] e-mail:', res.error)
}
