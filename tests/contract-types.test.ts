import { describe, it, expect } from 'vitest'
import { computeTaskOrderBill } from '@/lib/hr/attendance/bill'
import { computeRow } from '@/lib/hr/attendance/compute'
import { hasAttendanceList, hasBill, inMonthlySheet, contractLabel } from '@/lib/hr/contract-types'
import type { Worker } from '@/lib/hr/attendance/types'

describe('rodzaje umów', () => {
  it('co dostaje każdy rodzaj umowy', () => {
    expect([hasAttendanceList('civil_law'), hasBill('civil_law')]).toEqual([true, true])
    expect([hasAttendanceList('employment_contract'), hasBill('employment_contract')]).toEqual([true, false])
    expect([hasAttendanceList('task_order'), hasBill('task_order')]).toEqual([false, true])
    expect(inMonthlySheet('b2b')).toBe(false)
    expect(contractLabel('b2b')).toBe('Podwykonawca (B2B)')
    expect(contractLabel(undefined)).toBe('Umowa zlecenie')
  })
})

describe('rachunek do umowy o dzieło', () => {
  it('2000 zł z PIT-2: koszty 20%, podatek pokryty ulgą', () => {
    const b = computeTaskOrderBill({ amount: 2000, pit2: true })
    expect(b).toMatchObject({
      gross: 2000,
      zus: 0,
      health: 0,
      costs: 400,
      taxBase: 1600,
      tax: 192,
      relief: 192,
      advance: 0,
      toPay: 2000,
    })
  })
  it('2000 zł bez PIT-2: zaliczka 192 zł', () => {
    const b = computeTaskOrderBill({ amount: 2000, pit2: false })
    expect(b).toMatchObject({ advance: 192, toPay: 1808 })
  })
  it('do 200 zł: ryczałt 12% od całości', () => {
    const b = computeTaskOrderBill({ amount: 150, pit2: true })
    expect(b).toMatchObject({ costs: 0, relief: 0, advance: 18, toPay: 132 })
  })
  it('computeRow bierze kwotę, nie godziny', () => {
    const w = {
      id: '00000000-0000-0000-0000-000000000001',
      contract_type: 'task_order',
      pit2: false,
      hourly_rate: 31.4,
    } as Worker
    const { schedule, bill } = computeRow(
      '2026-10',
      { worker_id: w.id, hours: 160, mode: 'random', absences: '', start_time: '08:00', max_daily: 8, amount: 1000 },
      w,
      '2026-10-31',
    )
    expect(schedule.total).toBe(0)
    expect(bill.gross).toBe(1000)
    expect(bill.advance).toBe(96)
  })
})
