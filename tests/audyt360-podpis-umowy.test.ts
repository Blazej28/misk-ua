import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

/** Audyt 360, SEC-12: dwa dowolne podpisy w pliku to jeszcze nie podpisana umowa firmy. */
let db: ChaosDb
const files = new Map<string, Uint8Array>()
const linked = vi.hoisted(() => vi.fn(async () => null))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (t: string) => db.from(t),
    storage: {
      from: () => ({
        download: async (p: string) => ({ data: files.has(p) ? new Blob([files.get(p)! as BlobPart]) : null }),
        remove: async (ps: string[]) => ps.forEach(p => files.delete(p)),
      }),
    },
  }),
}))
vi.mock('@/lib/hr/contracts/register-server', () => ({ linkScanToRegister: linked }))

import { saveSignedVersion } from '@/lib/hr/contracts/esign-server'
import { needsSignatureReview } from '@/lib/hr/contracts/esign'

const enc = (s: string) => new TextEncoder().encode(s)
const sha = (s: string) => createHash('sha256').update(s).digest('base64')
const sig = (seed: string, ...digests: string[]) =>
  `<ds:Signature Id="${seed}"><ds:SignedInfo>${digests
    .map(d => `<ds:Reference><ds:DigestValue>${d}</ds:DigestValue></ds:Reference>`)
    .join('')}</ds:SignedInfo><ds:SignatureValue Id="v">${seed.repeat(120)}</ds:SignatureValue>` +
  `<ds:X509Certificate>${'C'.repeat(200)}</ds:X509Certificate></ds:Signature>`
const xml = (...sigs: string[]) => `<?xml version="1.0"?><Podpisane>${sigs.join('')}</Podpisane>`
const CONTRACT = sha('treść umowy')
const company = sig('a', CONTRACT, sha('atrybuty firmy'))

const save = (next: string, e_signatures = 1) => {
  files.set('nowy', enc(next))
  return saveSignedVersion({
    source: { id: 'D1', company_id: 'c1', worker_id: 'w1', name: 'Umowa.xml', e_signatures },
    path: 'nowy',
    fileName: 'umowa.xml',
    mimeType: 'application/xml',
    size: 1,
    createdBy: null,
    minSignatures: Math.max(2, e_signatures + 1),
  })
}
const saved = () => db.rows('attendance_worker_documents').find(d => d.id !== 'D1')
const status = () => db.rows('attendance_workers')[0].contract_sign_status

beforeEach(() => {
  db = new ChaosDb()
  files.clear()
  linked.mockClear()
  db.rows('attendance_worker_documents').push({ id: 'D1', company_id: 'c1', worker_id: 'w1', storage_path: 'firma' })
  db.rows('attendance_workers').push({ id: 'w1', company_id: 'c1', contract_sign_status: 'to_sign' })
  files.set('firma', enc(xml(company)))
})

describe('podpisana umowa w XML', () => {
  it('drugi podpis pod tą samą umową: podpisana', async () => {
    expect(await save(xml(company, sig('b', CONTRACT, sha('atrybuty pracownika'))))).toMatchObject({ review: false })
    expect(saved()).toMatchObject({ signed: true, e_signatures: 2 })
    expect(status()).toBe('scanned')
    expect(linked).toHaveBeenCalledTimes(1)
  })

  it('dwa podpisy pod plikiem PDF firmy (skrót pliku): podpisana', async () => {
    files.set('firma', enc('%PDF-1.7 umowa'))
    const h = sha('%PDF-1.7 umowa')
    expect(await save(xml(sig('a', h), sig('b', h)), 0)).toMatchObject({ review: false })
  })

  it.each([
    ['dwa obce podpisy', xml(sig('x', sha('inny')), sig('y', sha('inny')))],
    ['podpis firmy i podpis pod innym dokumentem', xml(company, sig('y', sha('inny')))],
    ['powtórzony podpis firmy', xml(company, company)],
  ])('%s: do sprawdzenia, nie podpisana', async (_n, next) => {
    expect(await save(next)).toMatchObject({ review: true })
    expect(saved()).toMatchObject({ signed: false, e_signatures: 2 })
    expect(needsSignatureReview(saved()!)).toBe(true)
    expect(status()).toBe('to_sign')
    expect(linked).not.toHaveBeenCalled()
  })

  it('błąd magazynu przy pliku firmy: do sprawdzenia, nie podpisana', async () => {
    files.delete('firma')
    await save(xml(company, sig('b', CONTRACT)))
    expect(saved()).toMatchObject({ signed: false })
    expect(status()).toBe('to_sign')
  })
})

it('PDF: błąd magazynu nie pomija porównania, obcy plik odrzucony', async () => {
  const cms = `<30${'a1'.repeat(600)}>`
  const pdf = (head: string) => {
    const one = (t: string) => {
      const start = `${t}\n/ByteRange [0 `
      const b = start.length + 30
      const nums = `${b} ${b + cms.length} 5]`.padEnd(30)
      return `${start}${nums}${cms}trailer`
    }
    return one(one(`%PDF-1.7 ${head}`))
  }
  files.delete('firma')
  expect(await save(pdf('umowa'))).toMatchObject({ review: true })
  expect(saved()).toMatchObject({ signed: false })
  files.set('firma', enc('%PDF-1.7 zupełnie inna umowa'))
  expect(await save(pdf('umowa'))).toHaveProperty('error')
})
