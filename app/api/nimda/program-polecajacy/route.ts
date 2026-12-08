import { NextRequest, NextResponse } from 'next/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { cleanOptionalPct, cleanSettings } from '@/lib/referral-program/core'
import {
  adminSetReferralStatus,
  adminUpdateCode,
  getReferralSettings,
  referralAdminOverview,
  saveReferralSettings,
  syncReferralCommissions,
} from '@/lib/referral-program/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** GET – panel superadmina „Program polecający”: ustawienia, linki z saldami, wszystkie polecenia. */
export async function GET() {
  const a = await requireSuperAdminUser()
  if (a.error) return a.error
  try {
    return NextResponse.json(await referralAdminOverview(), { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

/** PUT – ustawienia ogólne (procenty poziomu 1 i 2, data startu, włączony). */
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
 * PATCH { type: 'code', userId, l1Pct, l2Pct, blocked, note } – indywidualne stawki / blokada linku;
 * PATCH { type: 'referral', id, status, reason } – blokada polecenia (cofa naliczone prowizje) albo odblokowanie.
 */
export async function PATCH(request: NextRequest) {
  const a = await requireSuperAdminUser()
  if (a.error) return a.error
  const b = await request.json().catch(() => ({}))
  if (b?.type === 'code' && typeof b.userId === 'string') {
    const patch: Parameters<typeof adminUpdateCode>[1] = {}
    for (const k of ['l1Pct', 'l2Pct'] as const) {
      if (!(k in b)) continue
      const v = cleanOptionalPct(b[k])
      if (v !== null && typeof v === 'object') return NextResponse.json({ error: v.error }, { status: 400 })
      patch[k] = v
    }
    if (typeof b.blocked === 'boolean') patch.blocked = b.blocked
    if ('note' in b) patch.note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 500) : null
    const err = await adminUpdateCode(b.userId, patch)
    if (err) return NextResponse.json({ error: err }, { status: 500 })
    return NextResponse.json({ ok: true })
  }
  if (b?.type === 'referral' && typeof b.id === 'string' && (b.status === 'active' || b.status === 'blocked')) {
    const err = await adminSetReferralStatus(b.id, b.status, typeof b.reason === 'string' ? b.reason.slice(0, 200) : null)
    if (err) return NextResponse.json({ error: err }, { status: 500 })
    return NextResponse.json({ ok: true })
  }
  return NextResponse.json({ error: 'Nieprawidłowe dane' }, { status: 400 })
}

/** POST – przelicz prowizje teraz (to samo robi codzienny cron). */
export async function POST() {
  const a = await requireSuperAdminUser()
  if (a.error) return a.error
  const r = await syncReferralCommissions(Date.now() + 45_000)
  if (r.error) return NextResponse.json(r, { status: 500 })
  return NextResponse.json(r)
}
