import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb, gate } from './helpers/chaos-supabase'

// ten sam plik wysłany równocześnie WhatsAppem i e-mailem
// (albo dwa razy WhatsAppem) – odczyt AI trwa sekundy, więc oba żądania mijają sprawdzenie „ten plik już jest”.
// Unikalny indeks documents(company_id, file_sha256) miał to zatrzymać, ale odcisk zapisuje się po wstawieniu
// dokumentu, a wynik setFileSha256 (false = dubel) nie był sprawdzany.

let db: ChaosDb
let aiGate = gate()
let aiCalls = 0
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
const deleted: string[] = []
vi.mock('@/lib/storage/private-blob', () => ({
  putPrivateFile: vi.fn(async (path: string) => ({
    pathname: path,
    blobUrl: `blob://${path}`,
    url: `/api/files/${path}`,
  })),
  deletePrivateFiles: vi.fn(async (p: string[]) => void deleted.push(...p)),
}))
vi.mock('@/lib/documents/flow-server', () => ({ notifyAccountantsNewDocuments: vi.fn(async () => undefined) }))
vi.mock('@/lib/documents/company-move', () => ({ findOtherOwnCompany: vi.fn(async () => null) }))
vi.mock('@/lib/documents/analyze', () => ({
  analyzeDocument: vi.fn(async () => {
    if (++aiCalls >= 2) aiGate.open()
    await aiGate.wait()
    return {
      verification: 'ok',
      note: '',
      kind: 'other',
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
    }
  }),
}))

vi.mock('@/lib/marketplace/auto-import', () => ({ tryAutoImportPurchases: vi.fn(async () => null) }))
vi.mock('@/lib/documents/spreadsheet-summary', () => ({
  summarizeSpreadsheet: vi.fn(async () => {
    if (++aiCalls >= 2) aiGate.open()
    await aiGate.wait()
    return 'Arkusz z kosztami'
  }),
}))

import { saveWhatsAppDocument } from '@/lib/whatsapp/actions/document'
import { saveOtherFile } from '@/lib/documents/save-other-file'
import type { WaContext } from '@/lib/whatsapp/router'

const ctx = (): WaContext => ({
  text: '',
  normalized: '',
  media: [],
  phone: '+48500000000',
  messageId: null,
  user: { id: 'U', name: 'Jan', email: 'jan@example.test' },
  company: { id: 'F', name: 'Zefir test', nip: '5260250995' },
  role: 'company_owner',
  permissions: [],
  companies: [],
  stayInCompany: true,
})
const BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8])
const media = () => ({
  bytes: BYTES,
  contentType: 'image/jpeg',
  fileName: 'skan.jpg',
  storedUrl: '',
  originalName: 'skan.jpg',
})

beforeEach(() => {
  db = new ChaosDb()
  db.unique('documents', ['company_id', 'file_sha256'])
  aiGate = gate()
  aiCalls = 0
  deleted.length = 0
})

describe('ten sam plik równocześnie z dwóch kanałów', () => {
  it('WhatsApp + e-mail w tej samej chwili → jeden dokument w firmie', async () => {
    const [a, b] = await Promise.all([
      saveWhatsAppDocument(ctx(), media(), 0, { source: 'whatsapp' }),
      saveWhatsAppDocument(ctx(), media(), 0, { source: 'email' }),
    ])
    expect(db.rows('documents')).toHaveLength(1)
    expect([a, b].filter(l => l.includes('♻️'))).toHaveLength(1)
    // plik dubla nie zostaje w magazynie
    expect(deleted).toHaveLength(1)
  })

  it('drugi raz po zapisaniu pierwszego → „już jest”, bez drugiego dokumentu (bez zmian)', async () => {
    aiGate.open()
    await saveWhatsAppDocument(ctx(), media(), 0, { source: 'whatsapp' })
    const again = await saveWhatsAppDocument(ctx(), media(), 0, { source: 'email' })
    expect(again).toContain('♻️')
    expect(db.rows('documents')).toHaveLength(1)
  })

  it('ten sam arkusz z maila i WhatsAppa równocześnie (plik „inne”) → jeden dokument', async () => {
    const file = {
      companyId: 'F',
      userId: 'U',
      bytes: new TextEncoder().encode('data;kwota\n2026-12-01;100\n'),
      contentType: 'text/csv',
      fileName: 'koszty.csv',
      note: '',
    }
    const [a, b] = await Promise.all([
      saveOtherFile({ ...file, source: 'email' }),
      saveOtherFile({ ...file, source: 'whatsapp' }),
    ])
    expect(db.rows('documents')).toHaveLength(1)
    expect([a, b].filter(r => r.duplicate)).toHaveLength(1)
    expect(a.documentId).toBe(b.documentId)
  })
})
