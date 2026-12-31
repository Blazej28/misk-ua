import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { analysisColumns, documentStoragePath, ingestHint, invoiceSide } from '@/lib/documents/ingest'

// C-07: reguły przyjęcia dokumentu (rodzaj, ścieżka pliku, pola z odczytu AI) są w jednym miejscu
// dla „Dodaj dokument”, WhatsAppa i e-maila – kanał tylko odbiera plik i odpowiada.

const ROOT = join(__dirname, '..')
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

function files(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(join(ROOT, dir))) {
    const p = `${dir}/${n}`
    if (statSync(join(ROOT, p)).isDirectory()) files(p, out)
    else if (/\.tsx?$/.test(n)) out.push(p)
  }
  return out
}

describe('jedno wejście reguł przyjęcia dokumentu', () => {
  it('trasa uploadu nie sięga do kodu WhatsAppa ani innych tras', () => {
    const src = read('app/api/documents/upload/route.ts')
    expect(src).not.toMatch(/from '@\/lib\/whatsapp\//)
    expect(src).not.toMatch(/from '@\/app\//)
  })

  it('reguła rodzaju dokumentu jest zdefiniowana tylko w lib/documents/ingest.ts', () => {
    const defs = [...files('app'), ...files('lib')].filter(f =>
      /export (async )?function documentTypeFor\b/.test(read(f)),
    )
    expect(defs).toEqual(['lib/documents/ingest.ts'])
  })

  it('kanały budują ścieżkę pliku i pola AI wspólnymi funkcjami', () => {
    for (const f of ['app/api/documents/upload/route.ts', 'lib/whatsapp/actions/document.ts']) {
      const src = read(f)
      expect(src, f).toContain('documentStoragePath(')
      expect(src, f).toContain('analysisColumns(')
      expect(src, f).not.toMatch(/`documents\/\$\{companyId\}/)
    }
  })

  it('ścieżka pliku zawsze w folderze firmy, bez znaków spoza listy', () => {
    const now = new Date('2026-03-05T10:00:00Z')
    expect(documentStoragePath({ companyId: 'c1', source: 'upload', fileName: 'FV 1/2026 ł.pdf', now })).toBe(
      `documents/c1/2026/03/${now.getTime()}-FV_1_2026__.pdf`,
    )
    expect(documentStoragePath({ companyId: 'c1', source: 'whatsapp', ext: 'jpeg', index: 2, now })).toBe(
      `documents/c1/2026/03/whatsapp-2026-03-05-${now.getTime()}-2.jpeg`,
    )
    expect(documentStoragePath({ companyId: 'c1', source: 'email', ext: 'pdf', now })).toMatch(
      /^documents\/c1\/2026\/03\/email-2026-03-05-\d+-0\.pdf$/,
    )
  })

  it('podpowiedź bez polskich znaków i wielkich liter', () => {
    expect(ingestHint(['Faktura  SPRZEDAŻY', null, 'Łódź'])).toBe('faktura sprzedazy lodz')
  })

  it('„Faktura” bez strony: koszt albo sprzedaż wg odczytu AI', () => {
    expect(invoiceSide('invoice', { companyRole: 'buyer' })).toBe('cost_invoice')
    expect(invoiceSide('invoice', { companyRole: 'seller' })).toBe('sales_invoice')
    expect(invoiceSide('invoice', { companyRole: 'unclear' })).toBe('invoice')
    expect(invoiceSide('invoice', null)).toBe('invoice')
    expect(invoiceSide('receipt', { companyRole: 'seller' })).toBe('receipt')
  })

  it('pola z odczytu AI – puste bez odczytu', () => {
    expect(analysisColumns(null).ai_contractor_nip).toBeNull()
    const c = analysisColumns({
      verification: 'ok',
      note: null,
      authority: 'zus',
      number: 'FV 1',
      date: '2026-01-02',
      counterpartyNip: '1234563218',
      counterparty: 'Zefir',
      amount: 12.3,
      currency: 'PLN',
      confidence: 0.9,
    } as never)
    expect(c).toMatchObject({
      verification_status: 'ok',
      tax_authority: 'zus',
      ai_invoice_number: 'FV 1',
      ai_issue_date: '2026-01-02',
      ai_contractor_nip: '1234563218',
      ai_contractor_name: 'Zefir',
      ai_gross_amount: 12.3,
      ai_currency: 'PLN',
      ai_confidence: 0.9,
    })
  })
})
