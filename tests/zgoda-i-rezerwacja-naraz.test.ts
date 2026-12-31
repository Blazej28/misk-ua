/**
 * SEC-29: dwa kliknięcia klienta wysłane naraz (rezerwacja i odrzucenie, zgoda i odmowa) –
 * drugi zapis nie zmienia żadnego wiersza.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
const notify = vi.fn()
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/modules/server', () => ({
  getCompanyModules: async () => ({ bookings: true, service_orders: true }),
}))
vi.mock('@/lib/bookings/send', () => ({ sendCustomerMessage: async () => ({ status: 'manual' }) }))
vi.mock('@/lib/push/send', () => ({ sendPushToUser: async () => notify(), sendPushToCompany: async () => notify() }))

import { publicAction, publicView } from '@/lib/bookings/server'
import { publicDecision } from '@/lib/service-orders/server'

const TOKEN = 'a'.repeat(32)
const OFFER = '00000000-0000-4000-8000-0000000000a1'
const offer = () => db.rows('booking_offers')[0]

beforeEach(() => {
  db = new ChaosDb()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('propozycja terminu', () => {
  beforeEach(() => {
    db.rows('companies').push({ id: 'F', name: 'Warsztat' })
    db.rows('booking_offers').push({
      id: OFFER,
      company_id: 'F',
      token: TOKEN,
      status: 'open',
      slots: [],
      service_id: null,
      resource_id: null,
      appointment_id: null,
      reschedule_of: null,
      waitlist_id: null,
      customer_name: 'Jan',
      customer_phone: '500100200',
      expires_at: '2099-01-01T00:00:00Z',
    })
  })
  const twoSlots = async () => {
    const days = (await publicView(TOKEN))!.days
    const slots = (await publicView(TOKEN, days[days.length - 1]))!.day_slots
    return [slots[0].start, slots[4].start]
  }

  it('odrzucenie wysłane razem z rezerwacją nie nadpisuje rezerwacji', async () => {
    let raced = false
    db.before(o => {
      if (raced || o.table !== 'booking_offers' || o.op !== 'update') return
      raced = true
      Object.assign(offer(), { status: 'accepted', appointment_id: 'W1' })
    })
    expect(await publicAction(TOKEN, { action: 'decline' })).toHaveProperty('error')
    expect(offer()).toMatchObject({ status: 'accepted', appointment_id: 'W1' })
  })

  it('dwie rezerwacje z jednej propozycji naraz: jedna wizyta', async () => {
    const [a, b] = await twoSlots()
    const res = await Promise.all([
      publicAction(TOKEN, { action: 'book', start: a }),
      publicAction(TOKEN, { action: 'book', start: b }),
    ])
    expect(db.rows('booking_appointments')).toHaveLength(1)
    expect(res.filter(r => 'ok' in r)).toHaveLength(1)
    expect(offer()).toMatchObject({ status: 'accepted', appointment_id: db.rows('booking_appointments')[0].id })
  })

  it('nieudany zapis wizyty zostawia propozycję otwartą', async () => {
    const [a] = await twoSlots()
    db.failWhen(o => o.table === 'booking_appointments' && o.op === 'insert')
    expect(await publicAction(TOKEN, { action: 'book', start: a })).toHaveProperty('error')
    expect(offer().status).toBe('open')
  })
})

describe('zgoda na naprawę', () => {
  const order = () => db.rows('service_orders')[0]
  beforeEach(() => {
    db.rows('service_orders').push({
      id: 'Z',
      company_id: 'F',
      public_token: TOKEN,
      status: 'waiting_approval',
      price_mode: 'gross',
      estimate: 500,
      approval: null,
      approval_amount: null,
      approval_at: null,
      closed_on: null,
    })
  })
  const say = (decision: string, amount = 500) => publicDecision(TOKEN, { decision, amount })

  it('zgoda i odmowa naraz: zostaje pierwsza odpowiedź', async () => {
    const res = await Promise.all([say('accepted'), say('rejected')])
    expect(res.filter(r => 'ok' in r)).toHaveLength(1)
    expect(order().approval).toBe('ok' in res[0] ? 'accepted' : 'rejected')
  })

  it('nieaktualną zgodę (wyższa kwota) można zapisać na nowo', async () => {
    Object.assign(order(), { approval: 'accepted', approval_amount: 300, approval_at: '2026-12-01T10:00:00Z' })
    expect(await say('accepted')).toEqual({ ok: true })
    expect(order().approval_amount).toBe(500)
  })
})
