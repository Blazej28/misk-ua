import { NextRequest, NextResponse } from 'next/server'
import { CHANNELS, isContractorKey, normalizeCustomerPhone, normalizeEmail } from '@/lib/client-comm/core'
import { commGuard } from '@/lib/client-comm/guard'
import { db, getContact } from '@/lib/client-comm/server'
import { CC_T } from '@/lib/client-comm/texts'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET – dane kontaktowe, preferowany kanał i zgody klienta (rozszerzenie istniejącej kartoteki kontrahenta). */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const g = await commGuard(sp.get('company_id'), 'view')
  if (g.error) return g.error
  const key = sp.get('key')
  if (!isContractorKey(key)) return NextResponse.json({ error: CC_T.err.badKey }, { status: 400 })
  return NextResponse.json(
    { contact: await getContact(g.companyId, key) },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/** PUT – zapis kontaktu i zgód. Zmiana zgody zapisuje datę, kto i skąd (ewidencja zgód). */
export async function PUT(request: NextRequest) {
  const b = await request.json().catch(() => ({}))
  const g = await commGuard(b.company_id, 'send')
  if (g.error) return g.error
  if (!isContractorKey(b.key)) return NextResponse.json({ error: CC_T.err.badKey }, { status: 400 })
  const phoneRaw = typeof b.phone === 'string' ? b.phone.trim() : ''
  const phone = phoneRaw ? normalizeCustomerPhone(phoneRaw) : null
  if (phoneRaw && !phone) return NextResponse.json({ error: CC_T.err.badPhone }, { status: 400 })
  const emailRaw = typeof b.email === 'string' ? b.email.trim() : ''
  const email = emailRaw ? normalizeEmail(emailRaw) : null
  if (emailRaw && !email) return NextResponse.json({ error: CC_T.err.badEmail }, { status: 400 })
  const prev = await getContact(g.companyId, b.key)
  const now = new Date().toISOString()
  const source = (v: unknown) =>
    typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : CC_T.consentSourceManual(g.user.name)
  const consent = (field: 'consent_service' | 'consent_marketing', v: unknown) => {
    const next = v === true ? true : v === false ? false : null
    const was = prev ? (prev[field] as boolean | null) : null
    if (next === was) return {}
    return { [field]: next, [`${field}_at`]: now, [`${field}_source`]: source(b[`${field}_source`]) }
  }
  const row = {
    company_id: g.companyId,
    contractor_key: b.key,
    name: typeof b.name === 'string' ? b.name.trim().slice(0, 200) || null : (prev?.name ?? null),
    phone,
    email,
    preferred_channel: CHANNELS.includes(b.preferred_channel) ? b.preferred_channel : null,
    notes: typeof b.notes === 'string' ? b.notes.trim().slice(0, 1000) || null : (prev?.notes ?? null),
    ...consent('consent_service', b.consent_service),
    ...consent('consent_marketing', b.consent_marketing),
    updated_by: g.user.id,
    updated_at: now,
  }
  const d = db()
  const { error } = await d.from('customer_contacts').upsert(row, { onConflict: 'company_id,contractor_key' })
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  // Wiadomości od tego numeru, które przyszły zanim był w kartotece – przypinamy do klienta
  if (phone)
    await d
      .from('customer_messages')
      .update({ contractor_key: b.key })
      .eq('company_id', g.companyId)
      .eq('direction', 'in')
      .eq('from_address', phone)
      .is('contractor_key', null)
  return NextResponse.json({ ok: true, contact: await getContact(g.companyId, b.key) })
}
