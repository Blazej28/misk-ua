import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeDb } from './helpers/fake-supabase'

// C-09: pliki znikają z magazynu razem z danymi (dokument, polisa, trwale usunięta firma),
// a przeniesiony dokument zabiera plik do folderu nowej firmy.

const blob = vi.hoisted(() => ({
  del: vi.fn(async (_p: string[] | string) => undefined),
  list: vi.fn(),
  copy: vi.fn(async (_from: string, to: string) => ({ pathname: to })),
}))
vi.mock('@vercel/blob', () => ({ ...blob, put: vi.fn(), get: vi.fn(), head: vi.fn() }))

const h = vi.hoisted(() => ({ db: null as unknown as FakeDb }))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => h.db }))

import {
  copyFileToCompany,
  deleteStoredFiles,
  pathInCompany,
  purgeCompanyFiles,
  storedPath,
} from '@/lib/storage/retention'

beforeEach(() => {
  blob.del.mockClear()
  blob.list.mockReset()
  blob.copy.mockClear()
  h.db = new FakeDb()
})

describe('retencja plików', () => {
  it('ścieżka z adresu /api/files, adresu Blob i samej ścieżki; obce ścieżki odrzucone', () => {
    expect(storedPath('/api/files/documents/c1/2026/03/a.pdf')).toBe('documents/c1/2026/03/a.pdf')
    expect(storedPath('https://x.private.blob.vercel-storage.com/documents/c1/a%20b.pdf?x=1')).toBeNull()
    expect(storedPath('https://x.private.blob.vercel-storage.com/documents/c1/a.pdf')).toBe('documents/c1/a.pdf')
    expect(storedPath('documents/c1/../c2/a.pdf')).toBeNull()
    expect(storedPath('/etc/passwd')).toBeNull()
    expect(storedPath(null)).toBeNull()
  })

  it('usuwa plik razem z podglądem', async () => {
    const n = await deleteStoredFiles(['/api/files/documents/c1/2026/03/a.jpg', null, 'documents/c1/2026/03/a.jpg'])
    expect(n).toBe(1)
    expect(blob.del).toHaveBeenCalledWith(['documents/c1/2026/03/a.jpg', 'documents/c1/2026/03/a.jpg.podglad.webp'])
  })

  it('trwałe usunięcie firmy: kasuje jej pliki, zostawia pliki dokumentów innych firm', async () => {
    h.db.tables.documents = [{ id: 'd1', file_path: 'documents/c1/2026/01/przeniesiony.pdf' }]
    blob.list.mockImplementation(async ({ prefix }: { prefix: string }) =>
      prefix.startsWith('documents/')
        ? {
            blobs: [
              { pathname: 'documents/c1/2026/01/przeniesiony.pdf' },
              { pathname: 'documents/c1/2026/01/przeniesiony.pdf.podglad.webp' },
              { pathname: 'documents/c1/2026/01/swoj.pdf' },
            ],
            hasMore: false,
          }
        : { blobs: [{ pathname: 'messages/c1/00000000-0000-0000-0000-000000000000/z.png' }], hasMore: false },
    )
    const r = await purgeCompanyFiles('c1')
    expect(r).toEqual({ deleted: 2, kept: 2 })
    const deleted = blob.del.mock.calls.flatMap(c => c[0] as string[])
    expect(deleted).toEqual(['documents/c1/2026/01/swoj.pdf', 'messages/c1/00000000-0000-0000-0000-000000000000/z.png'])
  })

  it('trwałe usunięcie firmy: błąd odczytu dokumentów = nic nie usuwamy', async () => {
    h.db.failures['documents.select'] = 'timeout'
    await expect(purgeCompanyFiles('c1')).rejects.toThrow('timeout')
    expect(blob.del).not.toHaveBeenCalled()
  })

  it('trwałe usunięcie firmy: zostają też podpisane pliki i polisy innych firm', async () => {
    h.db.tables.documents = [
      { id: 'd1', file_path: 'documents/c2/x.pdf', e_signed_file_path: 'documents/c1/podpis.pdf' },
    ]
    h.db.tables.insurance_policies = [{ id: 'p1', document_url: '/api/files/documents/c1/polisa.pdf' }]
    blob.list.mockImplementation(async ({ prefix }: { prefix: string }) => ({
      blobs: prefix.startsWith('documents/')
        ? ['podpis.pdf', 'polisa.pdf', 'swoj.pdf'].map(f => ({ pathname: `documents/c1/${f}` }))
        : [],
      hasMore: false,
    }))
    expect(await purgeCompanyFiles('c1')).toEqual({ deleted: 1, kept: 2 })
    expect(blob.del).toHaveBeenCalledWith(['documents/c1/swoj.pdf'])
  })

  it('firma nadal istnieje (baza odmówiła usunięcia): pliki zostają', async () => {
    h.db.tables.companies = [{ id: 'c1' }]
    expect(await purgeCompanyFiles('c1')).toEqual({ deleted: 0, kept: 0 })
    expect(blob.list).not.toHaveBeenCalled()
  })

  it('nie rusza niczego przy dziwnym id firmy', async () => {
    expect(await purgeCompanyFiles('c1/../')).toEqual({ deleted: 0, kept: 0 })
    expect(blob.list).not.toHaveBeenCalled()
  })

  it('przeniesienie: ten sam plik w folderze nowej firmy', async () => {
    expect(pathInCompany('documents/c1/2026/03/a.pdf', 'c2')).toBe('documents/c2/2026/03/a.pdf')
    expect(pathInCompany('whatsapp/a.pdf', 'c2')).toBeNull()
    const r = await copyFileToCompany('documents/c1/2026/03/a.pdf', 'c2')
    expect(r).toEqual({ path: 'documents/c2/2026/03/a.pdf', url: '/api/files/documents/c2/2026/03/a.pdf' })
    expect(blob.copy).toHaveBeenCalledWith('documents/c1/2026/03/a.pdf', 'documents/c2/2026/03/a.pdf', {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: true,
    })
  })

  it('trasy usuwania korzystają ze wspólnej retencji', () => {
    const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')
    expect(read('app/api/documents/[id]/route.ts')).toContain('queueStoredFiles(')
    expect(read('app/api/insurance-policies/route.ts')).toContain('deleteStoredFiles(')
    expect(read('app/api/nimda/deleted-companies/route.ts')).toContain('queueCompanyFilesDeletion(')
    expect(read('lib/documents/company-move.ts')).toContain('copyFileToCompany(')
  })
})
