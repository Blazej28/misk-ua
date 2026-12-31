import { describe, it, expect, beforeEach } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { FakeDb } from './helpers/fake-supabase'
import { resolveOwnerIdentity } from '@/lib/zus/owner-pesel'

// PESEL z konta prywatnego trafia do KEDU / IWA / zgłoszeń ZUS (i KPiR) tylko wtedy,
// gdy właściciel tego konta jest Właścicielem firmy – sam NIP (publiczny w CEIDG) nie wystarcza.
const PESEL = '44051401359' // poprawna suma kontrolna (przykład z dokumentacji)
const NIP = '5260250995'

let db: FakeDb
const sb = () => db as unknown as SupabaseClient

beforeEach(() => {
  db = new FakeDb()
  db.rows('personal_accounts').push({ user_id: 'U', pesel: PESEL, first_name: 'Jan', last_name: 'Prywatny', nip: NIP })
  db.rows('companies').push({ id: 'F', nip: NIP, legal_form: 'jdg' })
})

describe('PESEL właściciela JDG z konta prywatnego', () => {
  it('firma z cudzym NIP (Właściciel V ≠ U) nie dostaje PESEL ani imienia z konta prywatnego U', async () => {
    db.rows('company_users').push({ company_id: 'F', user_id: 'V', role: 'company_owner' })
    // U jest w firmie, ale nie jako Właściciel – też nie wystarcza
    db.rows('company_users').push({ company_id: 'F', user_id: 'U', role: 'viewer' })
    const r = await resolveOwnerIdentity(sb(), { id: 'F', nip: NIP }, null)
    expect(r.pesel).toBeNull()
    expect(r.lastName).toBeNull()
    expect(r.source).toBeNull()
  })

  it('firma, której Właścicielem jest U, dostaje PESEL z jego konta prywatnego', async () => {
    db.rows('company_users').push({ company_id: 'F', user_id: 'U', role: 'company_owner' })
    const r = await resolveOwnerIdentity(sb(), { id: 'F', nip: NIP }, null)
    expect(r).toEqual({ pesel: PESEL, firstName: 'Jan', lastName: 'Prywatny', source: 'konto_prywatne' })
  })

  it('PESEL zapamiętany u klienta ma pierwszeństwo', async () => {
    db.rows('company_users').push({ company_id: 'F', user_id: 'V', role: 'company_owner' })
    const r = await resolveOwnerIdentity(sb(), { id: 'F', nip: NIP }, '02070803628')
    expect(r.source).toBe('zus')
    expect(r.pesel).toBe('02070803628')
  })
})
