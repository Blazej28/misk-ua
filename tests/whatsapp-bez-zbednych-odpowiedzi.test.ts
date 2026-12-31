import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

// Decyzja właściciela (22.12.2026): plik zapisany i nic do zrobienia → MiSKa nie odpisuje na WhatsAppie.
let db: ChaosDb
let kind = 'other'
let verification = 'to_verify'
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/storage/private-blob', () => ({
  putPrivateFile: vi.fn(async (path: string) => ({ pathname: path, url: `/api/files/${path}` })),
  deletePrivateFiles: vi.fn(async () => undefined),
}))
vi.mock('@/lib/documents/flow-server', () => ({ notifyAccountantsNewDocuments: vi.fn(async () => undefined) }))
vi.mock('@/lib/documents/company-move', () => ({ findOtherOwnCompany: vi.fn(async () => null) }))
vi.mock('@/lib/documents/analyze', () => ({
  analyzeDocument: vi.fn(async () => ({
    verification,
    note: 'Sprawdź, czy dotyczy firmy',
    kind,
    companyRole: null,
    authority: null,
    amount: null,
    currency: null,
    date: '2026-12-10',
    counterparty: null,
    counterpartyNip: null,
    number: null,
    confidence: 0.9,
    policy: null,
  })),
}))

import { documentAction } from '@/lib/whatsapp/actions/document'
import { normalizeText, type WaContext } from '@/lib/whatsapp/router'

let n = 0
const send = async (text = '', extra: Partial<WaContext> = {}) => {
  const res = await documentAction.handle({
    text,
    normalized: normalizeText(text),
    media: [
      {
        bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, ++n]),
        contentType: 'image/jpeg',
        fileName: 'a.jpg',
        storedUrl: '',
      },
    ],
    phone: '',
    messageId: null,
    user: { id: 'U', name: 'Jan', email: 'jan@example.test' },
    company: { id: 'F', name: 'Zefir test', nip: '5260250995' },
    role: 'company_owner',
    permissions: ['documents'],
    companies: [],
    ...extra,
  })
  return res!.background!()
}

beforeEach(() => {
  db = new ChaosDb()
  db.rows('projects').push(
    { id: 'p1', name: 'Zielone 8', company_id: 'F', status: 'active' },
    { id: 'p2', name: 'Hala Magnolia', company_id: 'F', status: 'active' },
  )
  kind = 'other'
  verification = 'to_verify'
})

describe('WhatsApp: bez odpowiedzi, gdy nic nie trzeba zrobić', () => {
  it('zwykłe zdjęcie: zapisane, bez odpowiedzi', async () => {
    expect(await send()).toBeNull()
    expect(db.rows('documents')).toHaveLength(1)
  })

  it('„dodaj do projektu …”: trafia do projektu, bez odpowiedzi', async () => {
    expect(await send('Proszę dodaj to do projektu Magnolia')).toBeNull()
    expect(db.rows('documents')[0]).toMatchObject({ project_id: 'p2' })
  })

  it('projekt o takiej nazwie nie istnieje: plik zapisany i jedna wiadomość', async () => {
    expect(await send('dodaj do projektu Kwiatowa')).toMatch(/не знайшла одного/)
    expect(db.rows('documents')).toHaveLength(1)
  })

  it('dokument do sprawdzenia, pytanie w podpisie i czat w aplikacji dostają odpowiedź', async () => {
    expect(await send('co to jest?')).toMatch(/Додано/)
    expect(await send('', { channel: 'app' })).toMatch(/Додано/)
    kind = 'contract'
    expect(await send()).toMatch(/Sprawdź, czy dotyczy firmy/)
    verification = 'ok'
    expect(await send()).toBeNull()
  })
})
