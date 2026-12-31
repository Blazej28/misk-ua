import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// migracja 477: zajęte miejsce i liczniki dokumentów oraz zdjęć (dopłaty ponad limit pakietu)
describe.skipIf(!DB_URL)('pliki firmy: miejsce, dokumenty, zdjęcia', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(1)
  })
  afterAll(() => db?.end())

  it('każdy plik liczy się raz: dokument, zdjęcie z budowy, WZ; bez KSeF, innych firm i innych miesięcy', async () => {
    const { companyId: a } = await seedCompany(db)
    const { companyId: b } = await seedCompany(db)
    const doc = (company: string, type: string, mime: string, size: number, path: string, source = 'upload') =>
      db.query(
        `insert into documents (company_id, document_type, file_name, mime_type, file_size, file_path, source, created_at)
         values ($1, $2, 'plik', $3, $4, $5, $6, '2026-12-10')`,
        [company, type, mime, size, path, source],
      )
    const file = (company: string, path: string, mime: string, bytes: number, at = '2026-12-10') =>
      db.query(
        'insert into company_files (path, company_id, mime_type, bytes, created_at) values ($1, $2, $3, $4, $5)',
        [path, company, mime, bytes, at],
      )
    // Faktura ma wiersz w obu tabelach
    await doc(a, 'cost_invoice', 'image/jpeg', 100, `documents/${a}/2026/12/f.jpg`)
    await file(a, `documents/${a}/2026/12/f.jpg`, 'image/jpeg', 100)
    await doc(a, 'other', 'image/jpeg', 10, `documents/${a}/2026/12/z.jpg`)
    await doc(a, 'cost_invoice', 'application/xml', 1, `ksef-${a}`, 'ksef')
    await file(a, `documents/${a}/budowy/2026/12/1.jpg`, 'image/jpeg', 1000)
    await file(a, `documents/${a}/wz/1.jpg`, 'image/jpeg', 10000)
    await file(a, `documents/${a}/kontrole/1/k.zip`, 'application/zip', 100000)
    await file(a, `documents/${a}/budowy/2026/11/1.jpg`, 'image/jpeg', 1000000, '2026-11-10')
    await file(b, `documents/${b}/budowy/2026/12/1.jpg`, 'image/jpeg', 5)

    const counts = await db.query(`select * from company_file_counts($1, '2026-12-01', '2027-01-01')`, [a])
    expect(counts.rows).toEqual([{ docs: '2', photos: '2' }])
    const bytes = await db.query(`select company_storage_bytes($1, '2027-01-01') as n`, [a])
    expect(bytes.rows[0].n).toBe('1111111')
  })
})
