import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { normalizeCustomerPhone } from '@/lib/client-comm/core'
import { senderFree } from '@/lib/client-comm/channels'
import { db } from '@/lib/client-comm/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const numOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined || String(v).trim() === '') return null
  const x = Number(String(v).replace(',', '.'))
  return Number.isFinite(x) && x >= 0 ? Math.round(x * 10000) / 10000 : null
}

/** GET – superadmin: prośby firm o numer od MiSK i numery już przydzielone. */
export async function GET() {
  const a = await requireSuperAdminUser()
  if (a.error) return a.error
  const d = db()
  const { data, error } = await d
    .from('customer_comm_channels')
    .select(
      'id, company_id, channel, mode, provider, status, sender_number, sender_name, provider_ref, waba_id, account_ref, request_note, requested_at, activated_at, last_error, number_cost, number_cost_currency, number_price',
    )
    .or('mode.eq.misk,status.eq.pending')
    .order('requested_at', { ascending: false })
    .limit(500)
  if (error)
    return NextResponse.json(
      { error: safeErrorText(error?.message), rows: [] },
      { status: safeErrorStatus(error?.message) },
    )
  const ids = [...new Set((data ?? []).map(r => r.company_id as string))]
  const { data: cos } = ids.length ? await d.from('companies').select('id, name').in('id', ids) : { data: [] }
  const names = new Map((cos ?? []).map(c => [String(c.id), String(c.name)]))
  return NextResponse.json(
    { rows: (data ?? []).map(r => ({ ...r, company_name: names.get(String(r.company_id)) ?? '' })) },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/** PUT – przydział numeru od MiSK firmie (dostawca, numer, identyfikator) albo jego wyłączenie. Jeden numer = jedna firma. */
export async function PUT(request: NextRequest) {
  const a = await requireSuperAdminUser()
  if (a.error) return a.error
  const b = await request.json().catch(() => ({}))
  const d = db()
  const { data: row } = await d
    .from('customer_comm_channels')
    .select('id, company_id, channel')
    .eq('id', String(b.id ?? ''))
    .maybeSingle()
  if (!row) return apiError(404, 'not_found')
  const status = ['active', 'pending', 'off'].includes(b.status) ? b.status : 'pending'
  const provider = ['meta', 'smsapi'].includes(b.provider) ? b.provider : row.channel === 'sms' ? 'smsapi' : 'meta'
  const number = b.sender_number ? normalizeCustomerPhone(String(b.sender_number)) : null
  const providerRef =
    typeof b.provider_ref === 'string' && b.provider_ref.trim() ? b.provider_ref.trim().slice(0, 64) : null
  if (status === 'active') {
    if (provider !== 'smsapi' && !number) return NextResponse.json({ error: 'Podaj numer nadawcy' }, { status: 400 })
    const taken = await senderFree(String(row.company_id), { providerRef, number })
    if (taken) return NextResponse.json({ error: taken }, { status: 400 })
  }
  const { error } = await d
    .from('customer_comm_channels')
    .update({
      mode: 'misk',
      provider,
      status,
      sender_number: number,
      sender_name: typeof b.sender_name === 'string' ? b.sender_name.trim().slice(0, 40) || null : null,
      provider_ref: providerRef,
      waba_id: typeof b.waba_id === 'string' ? b.waba_id.replace(/\D/g, '') || null : null,
      account_ref: typeof b.account_ref === 'string' ? b.account_ref.trim().slice(0, 64) || null : null,
      secret_sealed: null,
      // Koszt utrzymania numeru u dostawcy (dla statystyk marży) i opłata miesięczna dla firmy (pusta = z wariantu Business Plus)
      number_cost: numOrNull(b.number_cost),
      number_cost_currency: /^[A-Z]{3}$/.test(String(b.number_cost_currency ?? '').toUpperCase())
        ? String(b.number_cost_currency).toUpperCase()
        : 'USD',
      number_price: numOrNull(b.number_price),
      activated_at: status === 'active' ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', row.id)
  if (error)
    return NextResponse.json(
      {
        error: /duplicate key|unique/i.test(safeErrorText(error.message))
          ? 'Ten numer jest już przydzielony innej firmie'
          : error.message,
      },
      { status: 400 },
    )
  return NextResponse.json({ ok: true })
}
