import { NextRequest, NextResponse } from 'next/server'
import { requireServiceAccess } from '@/lib/service-panel/access'
import { BILL_CATEGORIES, PLAN_CODES, monthKey, parseBillingSettings, round2 } from '@/lib/comm-billing/core'
import {
  CURRENCY,
  billingStats,
  confirmTopup,
  getBillingSettings,
  saveBillingSettings,
  walletApply,
} from '@/lib/comm-billing/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const db = () => createServiceRoleClient()
const n = (v: unknown, d = 0) => {
  const x = Number(String(v ?? '').replace(',', '.'))
  return Number.isFinite(x) ? x : d
}
const nOrNull = (v: unknown) => (v === null || v === undefined || String(v).trim() === '' ? null : n(v, NaN))
const bad = (error: string) => NextResponse.json({ error: safeErrorText(error) }, { status: 400 })

/** GET – superadmin: ustawienia, warianty, cennik, pakiety, salda firm, zamówienia, księga, statystyki. */
export async function GET(request: NextRequest) {
  const a = await requireServiceAccess()
  if (a.error) return a.error
  const sp = request.nextUrl.searchParams
  const d = db()
  if (sp.get('q') !== null) {
    const q = String(sp.get('q')).trim()
    if (q.length < 2) return NextResponse.json({ companies: [] })
    const { data } = await d
      .from('companies')
      .select('id, name, nip')
      .or(`name.ilike.%${q.replace(/[%,()*"\\:]/g, '')}%,nip.ilike.%${q.replace(/\D/g, '') || 'x'}%`)
      .limit(20)
    return NextResponse.json({ companies: data ?? [] })
  }
  const month = /^\d{4}-\d{2}$/.test(sp.get('month') ?? '') ? String(sp.get('month')) : monthKey()
  const company = sp.get('company') || null
  let ledgerQ = d.from('comm_ledger').select('*').order('created_at', { ascending: false }).limit(300)
  if (company) ledgerQ = ledgerQ.eq('company_id', company)
  const [settings, plans, rates, packages, wallets, requests, ledger, stats] = await Promise.all([
    getBillingSettings(),
    d.from('comm_plans').select('*').order('sort'),
    d
      .from('comm_rates')
      .select('*')
      .order('channel')
      .order('category')
      .order('country')
      .order('valid_from', { ascending: false }),
    d.from('comm_packages').select('*').order('sort'),
    d.from('comm_wallets').select('*').order('updated_at', { ascending: false }).limit(1000),
    d.from('comm_topup_requests').select('*').order('created_at', { ascending: false }).limit(200),
    ledgerQ,
    billingStats(month),
  ])
  const err = [plans, rates, packages, wallets, requests, ledger].find(r => r.error)?.error
  if (err)
    return NextResponse.json(
      {
        error: /does not exist|schema cache/i.test(safeErrorText(err.message))
          ? 'Brak tabel – uruchom migrację 230 (rozliczanie komunikacji).'
          : err.message,
      },
      { status: 500 },
    )
  const ids = [
    ...new Set(
      [...(wallets.data ?? []), ...(requests.data ?? []), ...(ledger.data ?? [])].map(r => String(r.company_id)),
    ),
  ]
  const { data: cos } = ids.length ? await d.from('companies').select('id, name').in('id', ids) : { data: [] }
  const names = Object.fromEntries((cos ?? []).map(c => [String(c.id), String(c.name ?? '')]))
  return NextResponse.json(
    {
      currency: CURRENCY,
      month,
      settings,
      plans: plans.data,
      rates: rates.data,
      packages: packages.data,
      wallets: wallets.data,
      requests: requests.data,
      ledger: ledger.data,
      stats,
      names,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/** POST – zmiany superadmina (action). Kwoty i stawki tylko z tego panelu – nic na stałe w kodzie. */
export async function POST(request: NextRequest) {
  const a = await requireServiceAccess()
  if (a.error) return a.error
  const adminId = a.user.id
  const b = await request.json().catch(() => ({}))
  const d = db()
  const now = new Date().toISOString()

  switch (b.action) {
    case 'settings': {
      const cur = await getBillingSettings()
      const next = parseBillingSettings(
        { ...cur, ...b.settings, fx: { ...cur.fx, ...(b.settings?.fx ?? {}) } },
        CURRENCY,
      )
      const e = await saveBillingSettings(next)
      return e ? bad(e) : NextResponse.json({ ok: true, settings: next })
    }
    case 'plan_save': {
      if (!PLAN_CODES.includes(b.code)) return bad('Nieznany wariant')
      const { error } = await d
        .from('comm_plans')
        .update({
          name:
            String(b.name ?? '')
              .trim()
              .slice(0, 60) || b.code,
          description: typeof b.description === 'string' ? b.description.slice(0, 500) : null,
          monthly_fee: round2(Math.max(0, n(b.monthly_fee))),
          number_fee: round2(Math.max(0, n(b.number_fee))),
          active: b.active !== false,
          updated_by: adminId,
          updated_at: now,
        })
        .eq('code', b.code)
      return error ? bad(safeErrorText(error.message)) : NextResponse.json({ ok: true })
    }
    case 'rate_save': {
      const plan = b.plan === '*' || PLAN_CODES.includes(b.plan) ? b.plan : null
      const channel = b.channel === 'sms' || b.channel === 'whatsapp' ? b.channel : null
      const category = BILL_CATEGORIES.includes(b.category) ? b.category : null
      if (!plan || !channel || !category) return bad('Wybierz wariant, kanał i kategorię')
      if (channel === 'sms' && category !== 'sms') return bad('Dla SMS kategoria to „sms”')
      if (channel === 'whatsapp' && category === 'sms') return bad('Dla WhatsApp wybierz kategorię Meta')
      const clientPrice = nOrNull(b.client_price)
      const margin = nOrNull(b.margin_pct)
      if ((clientPrice === null || Number.isNaN(clientPrice)) && (margin === null || Number.isNaN(margin)))
        return bad('Podaj cenę dla klienta albo marżę %')
      if ((clientPrice ?? 0) < 0 || (margin ?? 0) < -100) return bad('Cena i marża nie mogą być ujemne')
      const country =
        String(b.country ?? '*')
          .trim()
          .toUpperCase() || '*'
      if (!/^(\*|[A-Z]{2})$/.test(country)) return bad('Kraj: kod ISO (PL, SK, UA…) albo *')
      const row = {
        plan,
        channel,
        category,
        country,
        provider_cost: Math.max(0, n(b.provider_cost)),
        cost_currency: /^[A-Z]{3}$/.test(String(b.cost_currency ?? '').toUpperCase())
          ? String(b.cost_currency).toUpperCase()
          : 'USD',
        client_price: clientPrice === null || Number.isNaN(clientPrice) ? null : clientPrice,
        margin_pct: margin === null || Number.isNaN(margin) ? null : margin,
        valid_from: /^\d{4}-\d{2}-\d{2}$/.test(b.valid_from ?? '') ? b.valid_from : now.slice(0, 10),
        valid_to: /^\d{4}-\d{2}-\d{2}$/.test(b.valid_to ?? '') ? b.valid_to : null,
        active: b.active !== false,
        note: typeof b.note === 'string' ? b.note.slice(0, 200) : null,
        updated_by: adminId,
        updated_at: now,
      }
      const { error } = b.id
        ? await d.from('comm_rates').update(row).eq('id', b.id)
        : await d.from('comm_rates').insert(row)
      return error ? bad(error.message) : NextResponse.json({ ok: true })
    }
    case 'rate_delete': {
      const { error } = await d
        .from('comm_rates')
        .delete()
        .eq('id', String(b.id ?? ''))
      return error ? bad(safeErrorText(error.message)) : NextResponse.json({ ok: true })
    }
    case 'package_save': {
      const channel = b.channel === 'sms' || b.channel === 'whatsapp' ? b.channel : null
      if (!channel) return bad('Wybierz kanał')
      const category = BILL_CATEGORIES.includes(b.category) ? b.category : null
      const row = {
        name: String(b.name ?? '')
          .trim()
          .slice(0, 80),
        channel,
        category,
        quantity: Math.floor(n(b.quantity)),
        price: round2(n(b.price)),
        currency: CURRENCY,
        validity_days: Math.floor(n(b.validity_days, 365)),
        active: b.active !== false,
        sort: Math.floor(n(b.sort)),
        updated_by: adminId,
      }
      if (!row.name || row.quantity <= 0 || row.price < 0 || row.validity_days <= 0)
        return bad('Podaj nazwę, liczbę wiadomości, cenę i ważność')
      const { error } = b.id
        ? await d.from('comm_packages').update(row).eq('id', b.id)
        : await d.from('comm_packages').insert(row)
      return error ? bad(error.message) : NextResponse.json({ ok: true })
    }
    case 'wallet_save': {
      const companyId = String(b.company_id ?? '')
      if (!companyId) return bad('Wybierz firmę')
      const row = {
        company_id: companyId,
        currency: CURRENCY,
        plan_code: PLAN_CODES.includes(b.plan_code) ? b.plan_code : null,
        low_balance_threshold: round2(Math.max(0, n(b.low_balance_threshold))),
        daily_limit: round2(Math.max(0, n(b.daily_limit))),
        monthly_limit: round2(Math.max(0, n(b.monthly_limit))),
        hourly_messages: Math.max(0, Math.floor(n(b.hourly_messages))),
        daily_messages: Math.max(0, Math.floor(n(b.daily_messages))),
        blocked: b.blocked === true,
        blocked_reason:
          b.blocked === true && typeof b.blocked_reason === 'string' ? b.blocked_reason.slice(0, 200) : null,
        updated_by: adminId,
        updated_at: now,
      }
      // Saldo zmienia się tylko przez księgę – tu nigdy
      const { error } = await d.from('comm_wallets').upsert(row, { onConflict: 'company_id' })
      return error ? bad(error.message) : NextResponse.json({ ok: true })
    }
    case 'wallet_credit': {
      const companyId = String(b.company_id ?? '')
      const amount = round2(n(b.amount))
      const nonce = String(b.nonce ?? '')
        .replace(/[^a-zA-Z0-9-]/g, '')
        .slice(0, 64)
      if (!companyId || !amount || nonce.length < 8) return bad('Podaj firmę i kwotę')
      const kind = b.kind === 'topup' ? 'topup' : 'adjustment'
      if (kind === 'topup' && amount < 0) return bad('Doładowanie musi być dodatnie (ujemne = korekta)')
      const r = await walletApply({
        companyId,
        amount,
        kind,
        key: `adm:${nonce}`,
        allowNegative: true,
        note: typeof b.note === 'string' ? b.note.slice(0, 200) : null,
        createdBy: adminId,
      })
      return r.ok ? NextResponse.json({ ok: true, balance: r.balance }) : bad(r.reason ?? 'Błąd')
    }
    case 'request_decide': {
      const r = await confirmTopup(String(b.id ?? ''), adminId, b.decision === 'cancelled' ? 'cancelled' : 'paid')
      return r.ok ? NextResponse.json({ ok: true }) : bad(r.error ?? 'Błąd')
    }
    case 'package_grant': {
      const companyId = String(b.company_id ?? '')
      const { data: p } = await d
        .from('comm_packages')
        .select('*')
        .eq('id', String(b.package_id ?? ''))
        .maybeSingle()
      const nonce = String(b.nonce ?? '')
        .replace(/[^a-zA-Z0-9-]/g, '')
        .slice(0, 64)
      if (!companyId || !p || nonce.length < 8) return bad('Wybierz firmę i pakiet')
      const r = await walletApply({
        companyId,
        amount: 0,
        kind: 'adjustment',
        key: `grant:${nonce}`,
        packageId: p.id,
        note: `Pakiet od MiSK: ${p.name}`,
        createdBy: adminId,
      })
      if (!r.ok) return bad(r.reason ?? 'Błąd')
      if (r.duplicate) return NextResponse.json({ ok: true })
      const { error } = await d.from('comm_company_packages').insert({
        company_id: companyId,
        package_id: p.id,
        name: p.name,
        channel: p.channel,
        category: p.category,
        quantity: p.quantity,
        price: 0,
        currency: p.currency,
        expires_at: new Date(Date.now() + Number(p.validity_days) * 24 * 3600_000).toISOString(),
        source: 'admin',
        created_by: adminId,
      })
      return error ? bad(safeErrorText(error.message)) : NextResponse.json({ ok: true })
    }
  }
  return bad('Nieznana operacja')
}
