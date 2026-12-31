import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { normalizePhone } from '@/lib/phone'
import type { WorkerKind } from '@/lib/site-workers/core'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

export interface WorkerSource {
  source: 'hr' | 'employee' | 'contractor'
  id: string
  name: string
  phone: string | null
  hourly_rate: number | null
  kind: WorkerKind
  /** Dopisek na liście wyboru (stanowisko, NIP…) */
  hint: string | null
}

/**
 * GET /api/site-workers/sources?company_id=… — osoby z bazy firmy do wyboru w „Dodaj pracownika”:
 * Kadry (lista obecności; umowa B2B = podwykonawca), kartoteka pracowników i kontrahenci (podwykonawcy).
 * Pomija osoby już dodane do pracowników na budowach.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, 'site_workers', 'site_workers')
  if (g.error) return g.error
  // Stawka z Kadr tylko dla osoby z dostępem do Kadr; sama „Pracownicy na budowach” jej nie pokazuje (P2-03)
  const seesRates = g.access.permissions.includes('hr')
  const supabase = createServiceRoleClient()
  const [hr, emp, contr, linked] = await Promise.all([
    supabase
      .from('attendance_workers')
      .select('id, first_name, last_name, phone, hourly_rate, contract_type, position, active')
      .eq('company_id', companyId!)
      .eq('active', true),
    supabase
      .from('employees')
      .select('id, first_name, last_name, phone, position, status')
      .eq('company_id', companyId!),
    allRows(
      supabase.from('invoice_contractors').select('id, name, nip, phone').eq('company_id', companyId!).order('name'),
    ),
    supabase.from('site_workers').select('employee_id, phone').eq('company_id', companyId!).eq('active', true),
  ])
  const usedIds = new Set((linked.data ?? []).map(l => l.employee_id).filter(Boolean))
  const usedPhones = new Set((linked.data ?? []).map(l => l.phone))
  const phone = (p: unknown) => normalizePhone(p)
  const out: WorkerSource[] = []
  const names = new Set<string>()
  for (const w of hr.data ?? []) {
    const name = `${w.first_name} ${w.last_name}`.trim()
    names.add(name.toLowerCase())
    out.push({
      source: 'hr',
      id: w.id,
      name,
      phone: phone(w.phone),
      hourly_rate: !seesRates || w.contract_type === 'b2b' ? null : Number(w.hourly_rate) || null,
      kind: w.contract_type === 'b2b' ? 'subcontractor' : 'employee',
      hint: w.position ?? (w.contract_type === 'b2b' ? 'Kadry · B2B' : 'Kadry'),
    })
  }
  for (const e of emp.data ?? []) {
    const name = `${e.first_name} ${e.last_name}`.trim()
    if (names.has(name.toLowerCase()) || e.status === 'terminated' || e.status === 'inactive') continue
    names.add(name.toLowerCase())
    out.push({
      source: 'employee',
      id: e.id,
      name,
      phone: phone(e.phone),
      hourly_rate: null,
      kind: 'employee',
      hint: e.position ?? 'Pracownicy',
    })
  }
  for (const c of contr.data ?? []) {
    if (!c.name) continue
    out.push({
      source: 'contractor',
      id: c.id,
      name: c.name,
      phone: phone(c.phone),
      hourly_rate: null,
      kind: 'subcontractor',
      hint: c.nip ? `Kontrahent · NIP ${c.nip}` : 'Kontrahent',
    })
  }
  return NextResponse.json({
    sources: out.filter(s => !usedIds.has(s.id) && !(s.phone && usedPhones.has(s.phone))),
  })
}
