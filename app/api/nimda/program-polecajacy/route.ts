import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { cleanOptionalPct, cleanPartner, cleanSettings } from '@/lib/referral-program/core'
import {
  adminAssignReferral,
  adminDeleteReferral,
  adminSetReferralStatus,
  adminUpdateCode,
  getReferralSettings,
  referralAdminOverview,
  saveReferralSettings,
  syncReferralCommissions,
} from '@/lib/referral-program/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** GET – panel superadmina „Program polecający”: ustawienia, linki z saldami, wszystkie polecenia. */
export async function GET() {
  const a = await requireSuperAdminUser()
  if (a.error) return a.error
  try {
    return NextResponse.json(await referralAdminOverview(), { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/** PUT – ustawienia ogólne (procenty poziomu 1, 2 i 3, data startu, włączony). */
export async function PUT(request: NextRequest) {
  const a = await requireSuperAdminUser()
  if (a.error) return a.error
  const b = await request.json().catch(() => ({}))
  const current = await getReferralSettings()
  const s = cleanSettings({ discountPct: current.discountPct, ...b })
  if ('error' in s) return NextResponse.json({ error: s.error }, { status: 400 })
  const err = await saveReferralSettings(s)
  if (err) return NextResponse.json({ error: err }, { status: 500 })
  return NextResponse.json({ ok: true, settings: s })
}

/**
 * PATCH { type: 'code', codeId, l1Pct, l2Pct, l3Pct, blocked, note, partnerPct, partnerMonths, partnerSince } – indywidualne stawki / blokada linku (osoby albo firmy);
 * PATCH { type: 'referral', id, status, reason } – blokada polecenia (cofa naliczone prowizje) albo odblokowanie.
 */
export async function PATCH(request: NextRequest) {
  const a = await requireSuperAdminUser()
  if (a.error) return a.error
  const b = await request.json().catch(() => ({}))
  if (b?.type === 'code' && typeof b.codeId === 'string') {
    const patch: Parameters<typeof adminUpdateCode>[1] = {}
    for (const k of ['l1Pct', 'l2Pct', 'l3Pct'] as const) {
      if (!(k in b)) continue
      const v = cleanOptionalPct(b[k])
      if (v !== null && typeof v === 'object') return NextResponse.json({ error: v.error }, { status: 400 })
      patch[k] = v
    }
    if (typeof b.blocked === 'boolean') patch.blocked = b.blocked
    if ('partnerPct' in b) {
      // Stawka partnerska: procent poziomu 1 przez N miesięcy od przyjścia firmy (pusty procent = wyłączona)
      const p = cleanPartner(b.partnerPct, b.partnerMonths)
      if (p && 'error' in p) return NextResponse.json({ error: p.error }, { status: 400 })
      const since =
        typeof b.partnerSince === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.partnerSince) ? b.partnerSince : null
      patch.partner = p ? { ...p, since } : null
    }
    if ('note' in b) patch.note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 500) : null
    const err = await adminUpdateCode(b.codeId, patch)
    if (err) return NextResponse.json({ error: err }, { status: 500 })
    return NextResponse.json({ ok: true })
  }
  if (b?.type === 'referral' && typeof b.id === 'string' && (b.status === 'active' || b.status === 'blocked')) {
    const err = await adminSetReferralStatus(
      b.id,
      b.status,
      typeof b.reason === 'string' ? b.reason.slice(0, 200) : null,
    )
    if (err) return NextResponse.json({ error: err }, { status: 500 })
    return NextResponse.json({ ok: true })
  }
  return apiError(400, 'invalid_data')
}

/**
 * POST {} – przelicz prowizje teraz (to samo robi codzienny cron);
 * POST { type: 'assign', referrer: e-mail osoby albo NIP firmy, referredNip } – ręczne przypisanie polecenia.
 */
export async function POST(request: NextRequest) {
  const a = await requireSuperAdminUser()
  if (a.error) return a.error
  const b = await request.json().catch(() => ({}))
  if (b?.type === 'assign') {
    if (typeof b.referrer !== 'string' || typeof b.referredNip !== 'string') return apiError(400, 'invalid_data')
    const res = await adminAssignReferral({ referrer: b.referrer, referredNip: b.referredNip })
    if (res.error) return NextResponse.json(res, { status: 400 })
    await syncReferralCommissions(Date.now() + 30_000)
    return NextResponse.json(res)
  }
  const r = await syncReferralCommissions(Date.now() + 45_000)
  if (r.error) return NextResponse.json(r, { status: 500 })
  return NextResponse.json(r)
}

/** DELETE ?id= – usunięcie błędnie przypisanego polecenia (z jego prowizjami). */
export async function DELETE(request: NextRequest) {
  const a = await requireSuperAdminUser()
  if (a.error) return a.error
  const id = new URL(request.url).searchParams.get('id')
  if (!id) return apiError(400, 'missing_id')
  const err = await adminDeleteReferral(id)
  if (err) return NextResponse.json({ error: err }, { status: 500 })
  return NextResponse.json({ ok: true })
}
