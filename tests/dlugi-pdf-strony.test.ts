/** Długi PDF: AI czyta tylko początek, więc wynik musi powiedzieć, ile stron przeczytano. */
import { beforeEach, expect, it, vi } from 'vitest'
import { PDFDocument } from 'pdf-lib'

interface Part {
  type: string
  text?: string
  data?: Uint8Array
}
const seen: number[] = []
vi.mock('@/lib/ai/private', () => ({
  generateText: async (o: { messages: { content: Part[] }[] }) => {
    const file = o.messages[0].content.find(x => x.type === 'file')
    seen.push((await PDFDocument.load(file!.data!)).getPageCount())
    return {
      text: '{"is_lease":true,"is_protocol":true,"is_inquiry":true,"confidence":0.95,"items":[],"notes":"ok","installments_count":36,"kind":"other"}',
      usage: {},
    }
  },
}))
vi.mock('@/lib/ai/budget', async orig => ({
  ...(await orig<typeof import('@/lib/ai/budget')>()),
  assertAiBudget: async () => {},
  aiBudgetExceededLimit: async () => null,
}))
vi.mock('@/lib/billing/usage', () => ({ recordAiTokens: async () => {} }))
vi.mock('@/lib/supabase/server', async () => {
  const { ChaosDb } = await import('./helpers/chaos-supabase')
  return { createServiceRoleClient: () => new ChaosDb() }
})

const pdf = async (pages: number) => {
  const d = await PDFDocument.create()
  for (let i = 1; i <= pages; i++) d.addPage().drawText(`strona ${i}`)
  return d.save()
}
const company = { id: 'x', name: 'Firma', nip: null }
const mime = 'application/pdf'

const cases: [string, number, (bytes: Uint8Array) => Promise<unknown>][] = [
  [
    'umowa budowlana',
    45,
    async bytes => (await import('@/lib/invoicing/contract-ai')).analyzeContract({ file: { bytes, mime }, company }),
  ],
  [
    'leasing',
    20,
    async bytes => (await import('@/lib/leases/read-contract')).readLeaseContract({ file: { bytes, mime }, company }),
  ],
  [
    'zapytanie ofertowe / przedmiar',
    40,
    async bytes =>
      (await import('@/lib/invoicing/offer-ai')).readInquiry({
        file: { bytes, mime, name: 'przedmiar.pdf' },
        company,
        companyId: 'x',
        catalog: [],
      }),
  ],
  [
    'protokół',
    20,
    async bytes => (await import('@/lib/invoicing/protocol-ai')).readProtocol({ file: { bytes, mime }, company }),
  ],
  [
    'umowa kadrowa',
    20,
    async bytes =>
      (await import('@/lib/hr/contracts/ai')).readHrDocument({ bytes, mime, company: 'Firma', companyId: 'x' }),
  ],
  [
    'dokument',
    20,
    async bytes =>
      (await import('@/lib/documents/analyze')).analyzeDocument({ file: { bytes, mime, name: 'a.pdf' }, company }),
  ],
]

beforeEach(() => {
  seen.length = 0
})

it.each(cases)('%s: plik %i stron – wynik mówi, że nie przeczytano całości', async (_name, pages, run) => {
  const out = JSON.stringify((await run(await pdf(pages))) ?? {})
  expect(seen[0]).toBeLessThan(pages)
  expect(out).toContain(`z ${pages}`)
})
