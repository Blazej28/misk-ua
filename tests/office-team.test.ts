import { describe, expect, it } from 'vitest'
import { isOfficeAdminRole, teamLoad } from '@/lib/office/team-core'

const today = '2026-12-17'
const ob = (company_id: string, due_date: string, sent_at: string | null = null) => ({
  company_id,
  tax_type: 'VAT',
  amount: 100,
  paid_amount: 0,
  due_date,
  status: null,
  sent_at,
  client_paid_at: null,
  month: '2026-11',
})

describe('Zarządzanie biurem → Zespół i obciążenie', () => {
  const staff = [
    { id: 'a', name: 'Anna', roles: ['accountant'] },
    { id: 'b', name: 'Basia', roles: ['accountant'] },
  ]

  it('liczy klientów, terminy, zadania i drugą parę oczu na osobę', () => {
    const rows = teamLoad({
      staff,
      companyIds: ['c1', 'c2', 'c3'],
      owners: [
        { company_id: 'c1', accountant_user_id: 'a' },
        { company_id: 'c2', accountant_user_id: 'b' },
        { company_id: 'c3', accountant_user_id: 'ktoś-spoza-biura' },
      ],
      obligations: [ob('c1', '2026-12-15'), ob('c1', '2026-12-20', '2026-12-10T10:00:00Z'), ob('c2', '2027-01-25')],
      tasks: [
        { assignee_id: 'b', due_date: '2026-12-01' },
        { assignee_id: 'b', due_date: null },
        { assignee_id: 'x', due_date: null },
      ],
      reviews: [
        { reviewer_id: 'a', requested_by: 'b', status: 'requested' },
        { reviewer_id: 'a', requested_by: 'b', status: 'changes' },
      ],
      today,
    })
    const a = rows.find(r => r.id === 'a')!
    const b = rows.find(r => r.id === 'b')!
    expect(a).toMatchObject({ clients: 1, toSend: 1, unpaid: 1, overdue: 1, reviewsWaiting: 1, reviewsToFix: 0 })
    expect(b).toMatchObject({ clients: 1, toSend: 0, tasksOpen: 2, tasksOverdue: 1, reviewsToFix: 1 })
    // Opiekun spoza biura = bez opiekuna, na końcu listy
    expect(rows.at(-1)).toMatchObject({ id: null, name: 'Bez opiekuna', clients: 1 })
  })

  it('bez wiersza „Bez opiekuna”, gdy każdy klient ma opiekuna', () => {
    const rows = teamLoad({
      staff,
      companyIds: ['c1'],
      owners: [{ company_id: 'c1', accountant_user_id: 'a' }],
      obligations: [],
      tasks: [],
      reviews: [],
      today,
    })
    expect(rows.map(r => r.id)).toEqual(['a', 'b'])
  })

  it('tylko administrator biura i superadmin', () => {
    expect(isOfficeAdminRole('accountant_admin')).toBe(true)
    expect(isOfficeAdminRole('super_admin')).toBe(true)
    expect(isOfficeAdminRole('accountant')).toBe(false)
    expect(isOfficeAdminRole(undefined)).toBe(false)
  })
})

describe('Panel biura: grupa „Zarządzanie biurem”', () => {
  it('rozliczenia biura, rentowność, AML i przesyłki w jednej grupie; „Zespół” tylko u administratora', async () => {
    const { buildPanelV2, OFFICE_MGMT_GROUP } = await import('@/components/nav/panel-v2')
    const plain = buildPanelV2({ known: false } as never, null)
    const mgmt = plain.office.filter(i => i.group === OFFICE_MGMT_GROUP).map(i => i.href)
    expect(mgmt).toEqual(['/biuro/faktury', '/companies/czas-pracy', '/biuro/aml']) // SK: bez modułu kurierów (przesyłki biura)
    expect(plain.office.some(i => i.href === '/biuro/zespol')).toBe(false)
    const admin = buildPanelV2({ known: false } as never, null, { officeAdmin: true })
    expect(admin.office.filter(i => i.group === OFFICE_MGMT_GROUP)[0].href).toBe('/biuro/zespol')
    // Grupa w jednym kawałku (podtytuł raz)
    const groups = admin.office.map(i => i.group)
    expect(groups.filter((g, i) => g !== groups[i - 1]).filter(g => g === OFFICE_MGMT_GROUP)).toHaveLength(1)
  })
})
