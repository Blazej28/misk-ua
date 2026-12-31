import { describe, expect, it } from 'vitest'
import { compare, groupGrants, maskId, normName } from '@/lib/ksef/permissions'

describe('uprawnienia w KSeF i w MiSK', () => {
  const raw = [
    {
      id: 'p1',
      authorizedIdentifier: { type: 'Pesel', value: '90010112345' },
      permissionScope: 'InvoiceRead',
      subjectPersonDetails: { firstName: 'Anna', lastName: 'Kowalska' },
      canDelegate: false,
    },
    {
      id: 'p2',
      authorizedIdentifier: { type: 'Pesel', value: '90010112345' },
      permissionScope: 'InvoiceWrite',
      subjectPersonDetails: { firstName: 'Anna', lastName: 'Kowalska' },
      canDelegate: true,
    },
    {
      id: 'e1',
      authorizedIdentifier: { type: 'Nip', value: '1234567890' },
      permissionScope: 'InvoiceRead',
      subjectEntityDetails: { fullName: 'Biuro Rachunkowe Sp. z o.o.' },
    },
  ]
  it('grupuje po osobie/podmiocie, maskuje identyfikator i nazywa uprawnienia po polsku', () => {
    const g = groupGrants(raw)
    expect(g.map(x => x.name)).toEqual(['Anna Kowalska', 'Biuro Rachunkowe Sp. z o.o.'])
    expect(g[0].permissions.map(p => p.scopePl)).toEqual(['przeglądanie faktur', 'wystawianie faktur'])
    expect(g[0].idMasked).toBe('PESEL •••••2345')
    expect(g[0].idMasked).not.toContain('900101')
    expect(g[1].kind).toBe('entity')
    expect(maskId('Nip', '1234567890')).toBe('NIP •••••7890')
  })
  it('łączy z osobami w MiSK po imieniu i nazwisku (bez polskich znaków i kolejności)', () => {
    expect(normName('Kowalska  Anna')).toBe(normName('anna kowalska'))
    expect(normName('Łukasz Żak')).toBe(normName('lukasz zak'))
    const r = compare(groupGrants(raw), [
      { userId: 'u1', name: 'Kowalska Anna', role: 'invoicer', roleLabel: 'Fakturzystka', invoices: true, ksef: true },
      {
        userId: 'u2',
        name: 'Jan Nowak',
        role: 'company_admin',
        roleLabel: 'Administrator',
        invoices: true,
        ksef: true,
      },
    ])
    expect(r.groups[0].misk?.userId).toBe('u1')
    expect(r.members.find(m => m.userId === 'u2')?.inKsef).toBe(false)
  })
})
