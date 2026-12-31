/**
 * Audyt architektury 20.12.2026 (AR3-N08): bramka akceptacji przed KSeF przy błędzie bazy zatrzymuje fakturę,
 * zamiast przepuścić ją jak w firmie bez ścieżek akceptacji. Atrapa bazy (bez sieci).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))

import { saleKsefGate } from '@/lib/approvals/server'

beforeEach(() => {
  db = new ChaosDb()
  db.rows('sales_invoices').push({ id: 'I1', company_id: 'F', status: 'issued', gross_total: 100 })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('bramka akceptacji przed KSeF', () => {
  it('bez ścieżek i bez awarii → przepuszcza', async () => {
    expect(await saleKsefGate('F', 'I1')).toBeNull()
  })
  it('błąd odczytu ścieżek → zatrzymuje fakturę', async () => {
    db.failWhen(o => o.table === 'approval_paths')
    expect(await saleKsefGate('F', 'I1')).toMatch(/nie wysłano jej do KSeF/)
  })
  it('błąd odczytu faktury → zatrzymuje fakturę', async () => {
    db.failWhen(o => o.table === 'sales_invoices')
    expect(await saleKsefGate('F', 'I1')).toMatch(/nie wysłano jej do KSeF/)
  })
})
