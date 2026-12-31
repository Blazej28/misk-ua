import { describe, expect, it } from 'vitest'
import {
  BUILTIN_TEMPLATES,
  fillVars,
  isKrsClient,
  matchesClient,
  pickRecipients,
  rateLimitError,
  subjectKey,
  validateBroadcast,
  type BroadcastClient,
} from '@/lib/office/broadcast-core'

const c = (p: Partial<BroadcastClient>): BroadcastClient => ({
  id: 'c1',
  name: 'Kowalski Budowa',
  nip: '123-456-78-90',
  legal_form: 'jdg',
  tax_form: 'liniowy',
  vat_payer: true,
  accountant_user_id: null,
  ...p,
})

describe('komunikaty biura: filtry klientów', () => {
  it('spółki w KRS bez JDG i spółek cywilnych', () => {
    expect(isKrsClient(c({ legal_form: 'spolka_zoo' }))).toBe(true)
    expect(isKrsClient(c({ legal_form: 'inna' }))).toBe(true)
    expect(isKrsClient(c({ legal_form: 'jdg' }))).toBe(false)
    expect(isKrsClient(c({ legal_form: 'spolka_cywilna' }))).toBe(false)
    expect(isKrsClient(c({ legal_form: null }))).toBe(false)
  })
  it('grupy, forma prawna, opodatkowanie i szukanie bez ogonków i po NIP', () => {
    expect(matchesClient(c({ legal_form: 'spolka_zoo' }), { group: 'krs' }, 'me')).toBe(true)
    expect(matchesClient(c({}), { group: 'krs' }, 'me')).toBe(false)
    expect(matchesClient(c({}), { group: 'jdg' }, 'me')).toBe(true)
    expect(matchesClient(c({ vat_payer: false }), { group: 'vat' }, 'me')).toBe(false)
    expect(matchesClient(c({ vat_payer: null }), { group: 'no_vat' }, 'me')).toBe(false)
    expect(matchesClient(c({ accountant_user_id: 'me' }), { group: 'mine' }, 'me')).toBe(true)
    expect(matchesClient(c({}), { group: 'mine' }, 'me')).toBe(false)
    expect(matchesClient(c({}), { legalForm: 'spolka_zoo' }, 'me')).toBe(false)
    expect(matchesClient(c({}), { taxForm: 'liniowy' }, 'me')).toBe(true)
    expect(matchesClient(c({ name: 'Łąka sp. z o.o.' }), { search: 'laka' }, 'me')).toBe(true)
    expect(matchesClient(c({}), { search: '45678' }, 'me')).toBe(true)
    expect(matchesClient(c({}), { search: 'nowak' }, 'me')).toBe(false)
  })
})

describe('komunikaty biura: odbiorcy i treść', () => {
  const members = [
    { user_id: 'owner', role: 'company_owner' },
    { user_id: 'admin', role: 'company_admin' },
    { user_id: 'emp', role: 'employee' },
    { user_id: 'acc', role: 'accountant' },
    { user_id: 'me', role: 'company_owner' },
    { user_id: 'office2', role: 'company_owner' },
    { user_id: 'owner', role: 'company_admin' },
  ]
  it('tylko wybrane role, bez księgowych, nadawcy i duplikatów', () => {
    const r = pickRecipients(members, ['company_owner', 'company_admin'], 'me', new Set(['office2']))
    expect(r.map(m => m.user_id)).toEqual(['owner', 'admin'])
    expect(pickRecipients(members, ['employee'], 'me').map(m => m.user_id)).toEqual(['emp'])
    expect(pickRecipients(members, ['accountant' as never], 'me')).toEqual([])
  })
  it('zmienne {{firma}} i {{nip}}', () => {
    expect(fillVars('Dla {{firma}} (NIP {{ nip }}), {{FIRMA}}', c({}))).toBe(
      'Dla Kowalski Budowa (NIP 123-456-78-90), Kowalski Budowa',
    )
    expect(fillVars('{{nip}}', c({ nip: null }))).toBe('')
  })
  it('temat porównywany bez wielkości liter, ogonków i spacji', () => {
    expect(subjectKey('  Zmiana  PKD w KRS ')).toBe(subjectKey('zmiana pkd w krs'))
    expect(subjectKey('Ważne')).toBe('wazne')
  })
  it('sprawdzenie danych formularza', () => {
    const ok = { subject: 'Temat', body: 'Treść', companyIds: ['a', 'a', 'b'], roles: ['company_owner', 'x'] }
    const v = validateBroadcast(ok)
    expect('error' in v).toBe(false)
    if (!('error' in v)) {
      expect(v.companyIds).toEqual(['a', 'b'])
      expect(v.roles).toEqual(['company_owner'])
      expect(v.sendEmail).toBe(false)
    }
    expect(validateBroadcast({ ...ok, subject: ' ' })).toEqual({ error: 'Wpisz temat komunikatu' })
    expect(validateBroadcast({ ...ok, companyIds: [] })).toHaveProperty('error')
    expect(validateBroadcast({ ...ok, roles: ['accountant'] })).toHaveProperty('error')
    expect(validateBroadcast({ ...ok, companyIds: Array.from({ length: 501 }, (_, i) => `c${i}`) })).toHaveProperty(
      'error',
    )
  })
  it('gotowe szablony mają nazwę, temat i treść', () => {
    for (const t of BUILTIN_TEMPLATES) expect(t.name && t.subject && t.body).toBeTruthy()
    expect(new Set(BUILTIN_TEMPLATES.map(t => t.id)).size).toBe(BUILTIN_TEMPLATES.length)
  })
})

describe('komunikaty biura: ochrona przed spamem', () => {
  const now = Date.parse('2026-12-15T12:00:00Z')
  const ago = (s: number) => new Date(now - s * 1000).toISOString()
  it('przerwa minuta po poprzedniej wysyłce', () => {
    expect(rateLimitError([ago(20)], now)).toMatch(/Odczekaj 40 s/)
    expect(rateLimitError([ago(61)], now)).toBeNull()
    expect(rateLimitError([], now)).toBeNull()
  })
  it('najwyżej 10 komunikatów na dobę', () => {
    expect(
      rateLimitError(
        Array.from({ length: 10 }, (_, i) => ago(3600 + i)),
        now,
      ),
    ).toMatch(/Limit 10/)
    expect(
      rateLimitError(
        Array.from({ length: 10 }, (_, i) => ago(90_000 + i)),
        now,
      ),
    ).toBeNull()
  })
})
