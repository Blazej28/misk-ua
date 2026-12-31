import { beforeEach, describe, expect, it, vi } from 'vitest'

// numer WhatsApp na kilku kontach – wiadomość nie trafia do „zgadniętego” konta
const users = [
  {
    id: 'a',
    name: 'Anna',
    email: 'a@t',
    phone: '+48600100200',
    role: 'client',
    is_demo: false,
    last_login_at: '2026-12-15',
  },
  {
    id: 'b',
    name: 'Bartek',
    email: 'b@t',
    phone: '600100200',
    role: 'client',
    is_demo: false,
    last_login_at: '2026-12-01',
  },
]
let rows = users
const inserts: { table: string; row: Record<string, unknown> }[] = []

vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {}
      for (const k of ['select', 'eq', 'in', 'is', 'order', 'limit', 'neq', 'gte', 'lte', 'not']) q[k] = () => q
      q.maybeSingle = async () => ({ data: null, error: null })
      q.single = async () => ({ data: null, error: null })
      q.insert = (row: Record<string, unknown>) => {
        inserts.push({ table, row })
        const r = { error: null, select: () => ({ single: async () => ({ data: { id: 'm1' }, error: null }) }) }
        return Object.assign(Promise.resolve(r), r)
      }
      q.then = (res: (v: unknown) => void) =>
        res({
          data: table === 'users' ? rows : table === 'company_users' ? rows.map(r => ({ user_id: r.id })) : [],
          error: null,
        })
      return q
    },
  }),
}))

import { AMBIGUOUS_PHONE, handleIncomingWhatsApp, pickPhoneAccount } from '@/lib/whatsapp/incoming'
import { PHONE_T } from '@/lib/auth/auth-texts'

beforeEach(() => {
  rows = users
  inserts.length = 0
})

describe('jeden numer – kilka kont', () => {
  it('dwa zwykłe konta z tym samym numerem → nie wybieramy żadnego', () => {
    expect(pickPhoneAccount(users, new Set(['a', 'b']))).toBe(AMBIGUOUS_PHONE)
  })
  it('konto demo i konto superadmina nie konkurują ze zwykłym kontem', () => {
    const demo = { id: 'd', role: 'client', is_demo: true }
    const root = { id: 'r', role: 'super_admin', is_demo: false }
    expect(pickPhoneAccount([demo, users[1], root], new Set(['b', 'r']))).toBe(users[1])
    expect(pickPhoneAccount([demo, root], new Set(['r']))).toBe(root)
    expect(pickPhoneAccount([], new Set())).toBeNull()
  })
  it('wiadomość z takiego numeru: prośba o uporządkowanie numeru, bez zapisu na koncie', async () => {
    const r = await handleIncomingWhatsApp({
      from: 'whatsapp:+48600100200',
      to: 'whatsapp:+48500000000',
      body: 'Wystaw fakturę dla Beta na 1000 zł',
      messageSid: 'wamid.1',
      accountSid: 'pn1',
      mediaFiles: [],
      numMedia: 0,
      rawPayload: {},
      startTime: Date.now(),
    } as never)
    expect(r.reply).toBe(PHONE_T.waAmbiguous)
    expect(r.company).toBeNull()
    expect(r.background).toBeNull()
    expect(inserts.map(i => i.table)).toEqual(['whatsapp_messages'])
    expect(inserts[0].row.company_id).toBeUndefined()
  })
})
