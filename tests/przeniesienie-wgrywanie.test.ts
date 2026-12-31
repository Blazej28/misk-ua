import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * Panel Bomba – POST /api/przeniesienie na syntetycznych plikach (baza i magazyn plików zamockowane, bez produkcji):
 * plik trafia do wybranej firmy (Moje dokumenty, nigdy jako faktura), dostaje pozycję checklisty i ją odhacza;
 * звітність ДПС z kodem innej firmy dostaje ostrzeżenie i nie odhacza niczego; pusty plik jest odrzucany.
 */

type Row = Record<string, unknown>
const writes: { table: string; op: string; payload: Row }[] = []
let companyNip: string | null = '14360570'
const ai = vi.fn(async () => null)

vi.mock('@/lib/auth/company-access', () => ({
  requireCompanyAccess: async () => ({ access: { user: { id: 'U1' } } }),
}))
vi.mock('@/lib/przeniesienie/ai', () => ({ recognizeWithAi: (...a: unknown[]) => ai(...(a as [])) }))
vi.mock('@/lib/storage/upload-staging', () => ({
  StagedFileError: class extends Error {},
  formFile: async (fd: FormData) => fd.get('file') as File | null,
}))
vi.mock('@/lib/storage/private-blob', () => ({ putPrivateFile: async () => ({ url: 'blob://x' }) }))
vi.mock('@/lib/documents/file-hash', () => ({
  fileSha256: () => 'a'.repeat(64),
  findSameFile: async () => null,
  setFileSha256: async () => true,
}))
vi.mock('@/lib/supabase/server', () => {
  const chain = (table: string) => {
    let op = 'select'
    let payload: Row = {}
    const q: Record<string, unknown> = {}
    const done = () => {
      if (op !== 'select') writes.push({ table, op, payload })
      if (table === 'companies') return { data: { nip: companyNip }, error: null }
      if (table === 'documents' && op === 'insert') return { data: { id: 'D1' }, error: null }
      if (table === 'data_migration_files') return { data: { id: 'F1', ...payload }, error: null }
      return { data: null, error: null }
    }
    for (const m of ['select', 'eq', 'order', 'limit'] as const) q[m] = () => q
    q.insert = (p: Row) => ((op = 'insert'), (payload = p), q)
    q.upsert = (p: Row) => ((op = 'upsert'), (payload = p), q)
    q.update = (p: Row) => ((op = 'update'), (payload = p), q)
    q.single = async () => done()
    q.maybeSingle = async () => done()
    q.then = (res: (v: unknown) => unknown) => Promise.resolve(done()).then(res)
    return q
  }
  return { createServiceRoleClient: () => ({ from: chain }) }
})

const jpk = (code: string, doc = 'J02') => `<?xml version="1.0" encoding="windows-1251"?>
<DECLAR><DECLARHEAD><TIN>${code}</TIN><C_DOC>${doc}</C_DOC><C_DOC_SUB>001</C_DOC_SUB></DECLARHEAD></DECLAR>`

async function upload(name: string, content: string | Uint8Array) {
  const fd = new FormData()
  fd.set('companyId', 'C1')
  fd.set('file', new File([content as BlobPart], name))
  const { POST } = await import('@/app/api/przeniesienie/route')
  const res = await POST(new NextRequest('http://localhost/api/przeniesienie', { method: 'POST', body: fd }))
  return { status: res.status, body: (await res.json()) as Row }
}

beforeEach(() => {
  writes.length = 0
  companyNip = '14360570'
  ai.mockClear()
})

describe('Panel Bomba – wgrywanie pliku do wybranej firmy', () => {
  it('ПДВ tej firmy: dokument w firmie C1 (rodzaj „other”, nie faktura), pozycja jpk_v7 odhaczona', async () => {
    const { status, body } = await upload('J0200125.xml', jpk('14360570'))
    expect(status).toBe(200)
    const doc = writes.find(w => w.table === 'documents' && w.op === 'insert')!.payload
    expect(doc.company_id).toBe('C1')
    expect(doc.document_type).toBe('other')
    expect((body.file as Row).item_key).toBe('jpk_v7')
    expect(writes.find(w => w.table === 'data_migration_items')?.payload).toMatchObject({
      company_id: 'C1',
      item_key: 'jpk_v7',
      status: 'have',
    })
    expect(ai).not.toHaveBeenCalled()
  })

  it('ПДВ z NIP-em innej firmy: ostrzeżenie, bez pozycji, bez odhaczania i bez AI', async () => {
    const { status, body } = await upload('J0200125.xml', jpk('00032129'))
    expect(status).toBe(200)
    const f = body.file as Row
    expect(f.item_key).toBeNull()
    expect(String(f.kind_label)).toContain('код у файлі 00032129')
    expect(String(f.action_text)).toContain('цієї компанії код 14360570')
    expect(writes.some(w => w.table === 'data_migration_items')).toBe(false)
    expect(ai).not.toHaveBeenCalled()
  })

  it('firma bez NIP-u: bez ostrzeżenia', async () => {
    companyNip = null
    const { body } = await upload('J0200125.xml', jpk('00032129'))
    expect((body.file as Row).item_key).toBe('jpk_v7')
  })

  it('polisa PDF: rodzaj dokumentu „policy”, pozycja polisy', async () => {
    const { body } = await upload('Поліс ОСЦПВ 12345.pdf', '%PDF-1.4\n%%EOF')
    expect(writes.find(w => w.table === 'documents')!.payload.document_type).toBe('policy')
    expect((body.file as Row).item_key).toBe('polisy')
  })

  it('Податкова накладна nie trafia do dokumentów jako faktura', async () => {
    const xml = jpk('14360570', 'J12')
    const { body } = await upload('J1201016.xml', xml)
    expect((body.file as Row).item_key).toBe('jpk_v7')
    expect(writes.find(w => w.table === 'documents')!.payload.document_type).toBe('other')
  })

  it('niepewny skan idzie do MiSKi (AI)', async () => {
    await upload('skan0001.pdf', '%PDF-1.4\n%%EOF')
    expect(ai).toHaveBeenCalledTimes(1)
  })

  it('pusty plik: 400 i nic nie zapisuje', async () => {
    const { status, body } = await upload('jpk_v7.xml', '')
    expect(status).toBe(400)
    expect(String(body.error)).toContain('pusty')
    expect(writes).toHaveLength(0)
  })
})
