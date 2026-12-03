import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildDraSelf, buildKedu, defaultTitleCode, draTotals, ownerHealthDetails, validateDraInput, type DraSelfInput } from '@/lib/zus/kedu'
import { socialZus } from '@/lib/settlement/zus'
import { pitParams } from '@/lib/pit/params'

// Przykład z poradnika ZUS DRA (maj 2026, skala, pełny ZUS z chorobowym, podstawa 5652 zł, zdrowotna 900 zł)
const z = socialZus({ variant: 'duzy', sickness: true })
const example: DraSelfInput = {
  month: '2026-05',
  dueDay: 20,
  payer: { nip: '123-456-32-18', shortName: 'Firma Jan Kowalski', lastName: 'Kowalski', firstName: 'Jan', pesel: '80010112345', birthDate: '1980-01-01' },
  titleCode: '0510',
  socialBase: z.base,
  accidentRatePct: 1.67,
  emerytalna: z.emerytalna,
  rentowa: z.rentowa,
  chorobowa: z.chorobowa,
  wypadkowa: z.wypadkowa,
  fp: z.fp,
  health: { form: 'skala', income: 10000, base: 10000, amount: 900 },
  filledOn: '2026-06-05',
}

const XSD = join(__dirname, 'fixtures', 'kedu', 'kedu_5_6.xsd')
function xmllint(xml: string): string | null {
  try {
    execFileSync('xmllint', ['--version'], { stdio: 'ignore' })
  } catch {
    return null // brak xmllint w środowisku – sprawdzamy tylko strukturę poniżej
  }
  const f = join(mkdtempSync(join(tmpdir(), 'kedu-')), 'dra.xml')
  writeFileSync(f, xml)
  try {
    execFileSync('xmllint', ['--noout', '--nonet', '--schema', XSD, f], { stdio: 'pipe' })
    return 'ok'
  } catch (e) {
    return String((e as { stderr?: Buffer }).stderr ?? e)
  }
}

describe('KEDU: DRA osoby płacącej za siebie', () => {
  it('kwoty jak w przykładzie z poradnika ZUS', () => {
    expect(z).toMatchObject({ base: 5652, emerytalna: 1103.27, rentowa: 452.16, chorobowa: 138.47, wypadkowa: 94.39, fp: 138.47 })
    expect(draTotals(example)).toEqual({ social: 1788.29, health: 900, fp: 138.47, toPay: 2826.76 })
  })

  it('pola bloków jak we wzorze DRA', () => {
    const x = buildDraSelf(example)
    expect(x).toContain('<I><p1>6</p1><p2><p1>01</p1><p2>2026-05</p2></p2></I>')
    expect(x).toContain('<II><p1>1234563218</p1><p3>80010112345</p3><p6>Firma Jan Kowalski</p6><p7>Kowalski</p7><p8>Jan</p8><p9>1980-01-01</p9></II>')
    expect(x).toContain('<III><p1>1</p1><p3>1.67</p3></III>')
    expect(x).toContain('<p4>1103.27</p4><p5>452.16</p5><p6>1555.43</p6>')
    expect(x).toContain('<p22>138.47</p22><p23>94.39</p23><p24>232.86</p24><p37>1788.29</p37>')
    expect(x).toContain('<VI><p2>900.00</p2><p5>900.00</p5><p7>900.00</p7></VI>')
    expect(x).toContain('<VII><p1>138.47</p1><p3>138.47</p3></VII>')
    expect(x).toContain('<IX><p2>2826.76</p2></IX>')
    expect(x).toContain('<X><p1><p1>0510</p1><p2>0</p2><p3>0</p3></p1><p2>5652.00</p2><p3>5652.00</p3><p4>5652.00</p4><p5>10000.00</p5></X>')
    expect(x).toContain('<XI><p1>1</p1><p2>10000.00</p2><p3>10000.00</p3><p4>900.00</p4></XI>')
    expect(x).not.toMatch(/<(\w+)><\/\1>/)
  })

  it('plik zgodny ze schematem kedu_5_6.xsd', () => {
    const variants: DraSelfInput[] = [
      example,
      { ...example, dueDay: 15, titleCode: '0570', ...socialZus({ variant: 'preferencyjny', sickness: false }), socialBase: 1441.8, payer: { nip: '1234563218', shortName: 'A&B <test>' } },
      { ...example, titleCode: '0540', socialBase: 0, emerytalna: 0, rentowa: 0, chorobowa: 0, wypadkowa: 0, fp: 0, health: { form: 'ryczalt', income: 120000, base: 9228.67, amount: 830.58 } },
      { ...example, health: { form: 'liniowy', income: 0, base: 3604.5, amount: 324.41 } },
    ]
    const xml = buildKedu(variants.map((v, i) => buildDraSelf(v, i + 1)))
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
    expect(xml).toContain('A&amp;B &lt;test&gt;')
    const r = xmllint(xml)
    if (r !== null) expect(r).toBe('ok')
  })

  it('zdrowotna właściciela wg formy (2026)', () => {
    const p = pitParams(2026)
    expect(ownerHealthDetails('skala', 10000, 0, p)).toEqual({ income: 10000, base: 10000, amount: 900 })
    expect(ownerHealthDetails('skala', 1000, 0, p)).toEqual({ income: 1000, base: 3604.5, amount: 324.41 })
    expect(ownerHealthDetails('liniowy', 20000, 0, p)).toEqual({ income: 20000, base: 20000, amount: 980 })
    expect(ownerHealthDetails('ryczalt', 0, 120000, p)).toEqual({ income: 120000, base: 9228.67, amount: 830.58 })
  })

  it('kod tytułu i walidacja danych', () => {
    expect(defaultTitleCode('duzy', null)).toBe('0510')
    expect(defaultTitleCode('preferencyjny', null)).toBe('0570')
    expect(defaultTitleCode('preferencyjny', 2500)).toBe('0590')
    expect(defaultTitleCode('ulga_na_start', null)).toBe('0540')
    expect(validateDraInput(example)).toEqual([])
    expect(validateDraInput({ ...example, payer: { nip: '12', shortName: '' } })).toEqual(['Firma nie ma poprawnego NIP (10 cyfr)', 'Brak nazwy firmy'])
  })
})
