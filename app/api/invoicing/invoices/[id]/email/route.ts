import { apiError } from '@/lib/http/api-errors'
import { keyRateLimited } from '@/lib/security/ip-rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { emailConfigured, parseEmails } from '@/lib/email/send'
import {
  appBaseUrl,
  companyTemplates,
  ensureShareToken,
  renderTemplate,
  withPaymentLine,
  sendInvoiceMessage,
  templateVars,
  type EmailKind,
} from '@/lib/invoicing/invoice-email'
import { loadInvoice } from '../shared'

export const dynamic = 'force-dynamic'

const KINDS: EmailKind[] = ['invoice', 'reminder', 'demand']

/**
 * GET /api/invoicing/invoices/[id]/email?kind=invoice|reminder|demand
 * — gotowa treść wiadomości (z szablonu), adresat, historia wysyłek.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return apiError(404, 'invoice_not_found')
  const g = await guardCompany(inv.company_id)
  if (g.error) return g.error
  const kind = (
    KINDS.includes(request.nextUrl.searchParams.get('kind') as EmailKind)
      ? request.nextUrl.searchParams.get('kind')
      : 'invoice'
  ) as EmailKind

  const supabase = createServiceRoleClient()
  const { data: history, error } = await supabase
    .from('invoice_emails')
    .select('id, kind, to_email, cc, subject, status, error, created_at')
    .eq('invoice_id', id)
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) return dbError(error.message)

  const tpl = await companyTemplates(inv.company_id)
  // Podgląd treści maila: link tworzy tylko osoba z prawem wystawiania faktur (A-M3, przegląd 15.12)
  const canShare = g.access.isSuperAdmin || g.access.permissions.includes('invoices')
  const token =
    inv.status !== 'issued'
      ? null
      : canShare
        ? await ensureShareToken(id, inv.company_id)
        : ((inv as { share_token?: string | null }).share_token ?? null)
  const link = token ? `${appBaseUrl(request.nextUrl.origin)}/f/${token}` : ''
  const vars = await templateVars(inv as never, link)
  return NextResponse.json({
    configured: emailConfigured(),
    to: inv.buyer_email ?? '',
    cc: tpl.copyToSelf && tpl.sellerEmail ? tpl.sellerEmail : '',
    subject: renderTemplate(tpl[kind].subject, vars),
    body: withPaymentLine(renderTemplate(tpl[kind].body, vars), vars),
    link,
    history: history ?? [],
  })
}

/** POST /api/invoicing/invoices/[id]/email — wysyłka (body: { kind, to, cc, subject, body }). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return apiError(404, 'invoice_not_found')
  const g = await guardCompany(inv.company_id, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  // Limit wysyłek z domeny aplikacji: 60 maili na godzinę na osobę (A-L9, przegląd 15.12)
  if (await keyRateLimited('invoice-email', g.user.id, 60, 60 * 60 * 1000))
    return NextResponse.json({ error: 'Za dużo wysyłek w ciągu godziny – spróbuj później' }, { status: 429 })
  // Adres i treść wpisuje użytkownik, więc jest też granica dobowa na firmę (audyt A1-06, F1-03)
  if (await keyRateLimited('invoice-email-co', inv.company_id, 500, 24 * 60 * 60 * 1000))
    return NextResponse.json({ error: 'Dzienny limit 500 e-maili z fakturami. Wróć jutro.' }, { status: 429 })
  if (inv.status !== 'issued')
    return NextResponse.json({ error: 'Wysłać można tylko wystawioną fakturę' }, { status: 409 })

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const kind = (KINDS.includes(body.kind as EmailKind) ? body.kind : 'invoice') as EmailKind
  const to = parseEmails(body.to)
  const cc = parseEmails(body.cc)
  if (!to.ok.length) return NextResponse.json({ error: 'Podaj adres e-mail odbiorcy' }, { status: 400 })
  if (to.ok.length + cc.ok.length > 10)
    return NextResponse.json({ error: 'Najwyżej 10 adresów w jednej wiadomości' }, { status: 400 })
  if (to.bad.length || cc.bad.length)
    return NextResponse.json({ error: `Nieprawidłowy adres: ${[...to.bad, ...cc.bad].join(', ')}` }, { status: 400 })
  const subject = String(body.subject ?? '')
    .trim()
    .slice(0, 300)
  const text = String(body.body ?? '')
    .trim()
    .slice(0, 20000)
  if (!subject || !text) return NextResponse.json({ error: 'Uzupełnij temat i treść' }, { status: 400 })

  const token = await ensureShareToken(id, inv.company_id, { renew: true })
  const link = `${appBaseUrl(request.nextUrl.origin)}/f/${token}`
  const tpl = await companyTemplates(inv.company_id)
  const r = await sendInvoiceMessage({
    invoice: inv as never,
    kind,
    to: to.ok,
    cc: cc.ok,
    subject,
    body: text,
    link,
    replyTo: tpl.replyTo,
    userId: g.user.id,
  })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 502 })

  // Pierwsza wysyłka: zapamiętujemy adres nabywcy na fakturze
  if (!inv.buyer_email) {
    await createServiceRoleClient().from('sales_invoices').update({ buyer_email: to.ok[0] }).eq('id', id)
  }
  return NextResponse.json({ ok: true })
}
