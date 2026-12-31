import { describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

// Runda 4 (R4-BFLA-01): „Zużycie” firmy (Ustawienia → „Zużycie”) widzą tylko Właściciel, Administrator i superadmin –
// tak jak kafelek w Ustawieniach. Wcześniej API oddawało liczniki każdej osobie z dostępem do firmy (np. Brygadziście).

let role = 'invoicer'
let superAdmin = false
vi.mock('@/lib/auth/company-access', () => ({
  requireCompanyAccess: async () => ({
    access: { user: { id: 'u1' }, role, isSuperAdmin: superAdmin, permissions: [] },
  }),
}))
vi.mock('@/lib/billing/usage', () => ({
  isMonth: (m: string) => /^\d{4}-\d{2}$/.test(m),
  getUsage: async () => ({ sales_invoices: 18 }),
}))

import { GET } from '@/app/api/billing/usage/route'
const call = () => GET(new NextRequest('http://localhost/api/billing/usage?company_id=f1&month=2026-12'))

describe('GET /api/billing/usage – tylko Właściciel i Administrator', () => {
  it.each(['invoicer', 'hr', 'viewer', 'employee', 'accountant'])('%s → 403', async r => {
    role = r
    superAdmin = false
    const res = (await call()) as NextResponse
    expect(res.status).toBe(403)
  })
  it.each(['company_owner', 'company_admin'])('%s → 200', async r => {
    role = r
    superAdmin = false
    expect(((await call()) as NextResponse).status).toBe(200)
  })
  it('superadmin → 200', async () => {
    role = 'client'
    superAdmin = true
    expect(((await call()) as NextResponse).status).toBe(200)
  })
})
