import { describe, expect, it } from 'vitest'
import { costInHome, partInHome, type ProjectCost } from '@/lib/invoicing/projects'
import {
  billGroups,
  costInCurrency,
  planSplit,
  sameBill,
  sellerIsProvider,
  splitInvoice,
} from '@/lib/it-projects/invoice-split-core'

const sum = (l: number[]) => Math.round(l.reduce((a, b) => a + b, 0) * 100) / 100
const vercel = (account?: string) => ({ provider: 'vercel', name: 'Vercel', config: { account } })

describe('jedna faktura portalu na kilka projektów', () => {
  it('ta sama faktura = ten sam portal i konto; konto niewpisane pasuje, „Inny portal” po nazwie', () => {
    expect(sameBill(vercel('newflow'), vercel('NewFlow'))).toBe(true)
    expect(sameBill(vercel('newflow'), vercel('inny'))).toBe(false)
    expect(sameBill(vercel('newflow'), vercel())).toBe(true)
    expect(sameBill(vercel(), { provider: 'github', name: 'GitHub' })).toBe(false)
    expect(sameBill({ provider: 'other', name: 'nazwa.pl' }, { provider: 'other', name: 'inna.pl' })).toBe(false)
    expect(
      billGroups([
        { id: '1', ...vercel() },
        { id: '2', ...vercel('a') },
        { id: '3', ...vercel('b') },
      ]).map(g => g.label),
    ).toEqual(['Vercel · a', 'Vercel · b'])
  })

  it('sprzedawca z faktury wskazuje portal', () => {
    expect(sellerIsProvider('Vercel Inc.', vercel())).toBe(true)
    expect(sellerIsProvider('Amazon Web Services EMEA SARL', { provider: 'aws', name: 'x' })).toBe(true)
    expect(sellerIsProvider('Castorama', vercel())).toBe(false)
    expect(sellerIsProvider(null, vercel())).toBe(false)
  })

  it('jeden projekt dostaje całą fakturę', () => {
    expect(planSplit(100, [{ project_id: 'a', cost: 60 }])).toEqual([{ project_id: 'a', cost: 60, net: 100 }])
  })

  it('kilka: każdy swój koszt, reszta zostaje ogólna; prawie równe albo większe = cała faktura proporcjonalnie', () => {
    const two = (a: number | null, b: number | null) =>
      planSplit(100, [
        { project_id: 'a', cost: a },
        { project_id: 'b', cost: b },
      ]).map(r => r.net)
    expect(two(30, 50)).toEqual([30, 50])
    expect(two(24, 72)).toEqual([25, 75])
    expect(two(100, 300)).toEqual([25, 75])
    expect(two(30, null)).toEqual([30, 0])
    expect(two(null, null)).toEqual([0, 0])
  })

  it('7 projektów: netto i brutto co do grosza równe fakturze', () => {
    const plan = planSplit(
      100.01,
      [3.33, 7.1, 11, 0.5, 40, 22.22, 90].map((cost, i) => ({ project_id: String(i), cost })),
    )
    expect(sum(plan.map(p => p.net))).toBe(100.01)
    const r = splitInvoice({ net: 100.01, gross: 123.02 }, plan)
    if ('error' in r) throw new Error(r.error)
    expect(r.parts).toHaveLength(7)
    expect(sum(r.parts.map(p => p.gross))).toBe(123.02)
  })

  it('niepodzielona reszta to koszt ogólny, a błędne kwoty są odrzucane', () => {
    expect(splitInvoice({ net: 100, gross: 123 }, [{ project_id: 'a', net: 40 }])).toEqual({
      parts: [
        { project_id: 'a', net: 40, gross: 49.2, percent: 40 },
        { project_id: null, net: 60, gross: 73.8, percent: 60 },
      ],
    })
    const bad = (net: number, shares: { project_id: string; net: number }[]) =>
      expect(splitInvoice({ net, gross: net }, shares)).toHaveProperty('error')
    bad(100, [{ project_id: 'a', net: 100.01 }])
    bad(100, [{ project_id: 'a', net: NaN }])
    bad(100, [{ project_id: 'a', net: 0 }])
    bad(-5, [{ project_id: 'a', net: 1 }])
    bad(100, [
      { project_id: 'a', net: 10 },
      { project_id: 'a', net: 10 },
    ])
  })

  it('koszt w walucie faktury', () => {
    const usd = { amount: 10, currency: 'USD', fx_rate: 4 }
    expect(costInCurrency(usd, 'USD', 3.9)).toBe(10)
    expect(costInCurrency(usd, 'PLN', 1)).toBe(40)
    expect(costInCurrency(usd, 'EUR', 4.2)).toBe(9.52)
    expect(costInCurrency({ ...usd, fx_rate: null }, 'PLN', 1)).toBeNull()
  })

  it('faktura w dolarach wchodzi do kosztów projektu w złotych', () => {
    const c = { net_amount: 100, vat_amount: 0, gross_amount: 100, net_pln: 400, vat_pln: 0, gross_pln: 400 }
    expect(costInHome(c as unknown as ProjectCost)).toEqual({ net_amount: 400, vat_amount: 0, gross_amount: 400 })
    expect(partInHome(25, 100, 400)).toBe(100)
    expect(partInHome(25, 100, null)).toBe(25)
  })
})
