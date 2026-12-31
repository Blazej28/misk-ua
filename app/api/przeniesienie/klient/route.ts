import { isValidUaCompanyCode, TAX_ID_T } from '@/lib/country/ua/ids'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { canAccessCompany, officeWriteBlocked, requireAccountantPanel } from '@/lib/auth/company-access'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { findCompanyByNip } from '@/lib/join-request'
import { newCompanyUserId } from '@/lib/team-server'
import { logAccessEvent } from '@/lib/access-history'
import { isLegalForm } from '@/lib/tax-forms'
import { createOwnerInvite } from '@/lib/przeniesienie/client-server'
import { isDemoRequest } from '@/lib/demo/guard'
import { keyRateLimited } from '@/lib/security/ip-rate-limit'
import { DEMO_BLOCKED_MESSAGE } from '@/lib/demo/kinds'

export const dynamic = 'force-dynamic'

const str = (v: unknown, n = 300) => (typeof v === 'string' ? v.trim().slice(0, n) : '')
const TAX_FORMS = ['skala', 'liniowy', 'ryczalt', 'cit_19', 'cit_9', 'estonski_cit']
/** Nowe firmy z Panelu Bomba na osobę na dobę: przenosiny całego biura mieszczą się, masowe zajmowanie NIP-ów nie. */
const NEW_CLIENTS_PER_DAY = 100

/**
 * POST { nip, name, street, city, postal_code, regon, krs, legal_form, tax_form, vat_payer, owner_name, email, phone }
 * Panel Bomba → „Nowy klient od starego biura”: biuro zakłada firmę klienta (osoba zakładająca dostaje w niej
 * rolę Księgowa, NIE Właściciel) i od razu zaprasza właściciela e-mailem albo WhatsAppem. Właściciel dostaje dostęp
 * dopiero, gdy księgowa potwierdzi, że to on (zaproszenia: /api/przeniesienie/zaproszenia).
 * Firma o tym NIP już w MiSK: nie zakładamy drugiej i nie dajemy dostępu do jej danych.
 */
export async function POST(request: NextRequest) {
  // Konto biura (księgowa) albo osoba, która jest księgową w którejś firmie
  const panel = await requireAccountantPanel()
  if (panel.error) return panel.error
  const user = panel.user
  const blocked = await officeWriteBlocked(user)
  if (blocked) return blocked
  // Konto demo nie zakłada prawdziwych firm: firma z cudzym NIP blokowałaby rejestrację tej firmy w MiSK
  if (await isDemoRequest()) return NextResponse.json({ error: DEMO_BLOCKED_MESSAGE }, { status: 403 })
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const nip = str(b.nip, 20).replace(/\D/g, '')
  const name = str(b.name, 300)
  if (!isValidUaCompanyCode(nip)) return NextResponse.json({ error: TAX_ID_T.invalid }, { status: 400 })
  if (!name) return NextResponse.json({ error: 'Podaj nazwę firmy' }, { status: 400 })
  if (await keyRateLimited('bomba-nowy-klient', user.id, NEW_CLIENTS_PER_DAY, 86_400_000))
    return NextResponse.json({ error: 'Dzienny limit nowych firm. Spróbuj jutro albo napisz do nas.' }, { status: 429 })

  const db = createServiceRoleClient()
  const existing = await findCompanyByNip(nip)
  if (existing) {
    if (await canAccessCompany(user, existing.id, { write: false }))
      return NextResponse.json({ existing: true, companyId: existing.id, name: existing.name })
    return NextResponse.json(
      {
        error:
          'Ta firma ma już konto w MiSK. Poproś klienta, żeby zaprosił biuro: Firma → Dostępy firmy → „Zaproś osobę” z rolą Księgowa.',
        nipExists: true,
      },
      { status: 409 },
    )
  }

  const legal = isLegalForm(b.legal_form) ? (b.legal_form as string) : null
  const tax = TAX_FORMS.includes(String(b.tax_form)) ? String(b.tax_form) : null
  const companyId = `company-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
  const now = new Date().toISOString()
  const { error: cErr } = await db.from('companies').insert({
    id: companyId,
    name,
    nip,
    regon: str(b.regon, 20) || null,
    krs: str(b.krs, 20) || null,
    address: str(b.street, 300) || null,
    city: str(b.city, 120) || null,
    postal_code: str(b.postal_code, 12) || null,
    ...(legal ? { legal_form: legal } : {}),
    ...(tax ? { tax_form: tax } : {}),
    ...(typeof b.vat_payer === 'boolean' ? { vat_payer: b.vat_payer } : {}),
    status: 'active',
    created_at: now,
    updated_at: now,
  })
  if (cErr) {
    // Ktoś założył tę firmę w tej samej chwili (unikalny NIP)
    if (cErr.code === '23505')
      return NextResponse.json({ error: 'Компанія з цим кодом щойно з’явилася в MiSK' }, { status: 409 })
    return NextResponse.json({ error: safeErrorText(cErr.message) }, { status: safeErrorStatus(cErr.message) })
  }
  const { error: uErr } = await db.from('company_users').insert({
    id: newCompanyUserId(),
    company_id: companyId,
    user_id: user.id,
    role: 'accountant',
    permissions: null,
  })
  if (uErr) {
    await db.from('companies').delete().eq('id', companyId)
    return NextResponse.json({ error: safeErrorText(uErr.message) }, { status: safeErrorStatus(uErr.message) })
  }
  await logAccessEvent({
    companyId,
    action: 'granted',
    actor: { id: user.id, name: user.name },
    target: { userId: user.id, name: user.name, email: user.email },
    role: 'accountant',
    details: { source: 'panel_bomba_new_client' },
  })

  const email = str(b.email, 200) || null
  const phone = str(b.phone, 30) || null
  let invite: Awaited<ReturnType<typeof createOwnerInvite>> | null = null
  if (email || phone) {
    invite = await createOwnerInvite({
      companyId,
      companyName: name,
      user,
      ownerName: str(b.owner_name, 200) || null,
      email,
      phone,
    })
  }
  return NextResponse.json({
    companyId,
    name,
    invite:
      invite && invite.ok
        ? {
            emailSent: invite.emailSent,
            whatsappSent: invite.whatsappSent,
            whatsappLink: invite.whatsappLink,
          }
        : null,
    inviteError: invite && !invite.ok ? invite.error : null,
  })
}
