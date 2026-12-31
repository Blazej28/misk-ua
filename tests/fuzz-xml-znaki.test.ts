import { describe, expect, it } from 'vitest'
import { XMLParser } from 'fast-xml-parser'
import { buildFa3Xml, type Fa3Invoice, type Fa3Item } from '@/lib/invoicing/fa3-xml'
import { buildJpkV7Xml } from '@/lib/jpk/jpk-v7'
import type { VatRegister, VatRow } from '@/lib/jpk/vat-register'
import { readInvoiceDoc } from '@/lib/invoice-doc'
import { findCounterexample, invalidXmlChars, nastyString, seedFromEnv } from './fuzz-helpers'

/**
 * pliki do urzędów (KSeF FA(3), JPK_V7) z tekstem od użytkownika
 * (nazwa pozycji, nabywcy, kontrahenta) muszą być poprawnym XML 1.0 – inaczej KSeF / bramka MF odrzuca cały
 * dokument. Miękki enter z Worda (U+000B), znaki U+0001…U+001F z kopiowania z PDF, U+FFFE, samotne surogaty.
 */

const SEED = seedFromEnv(20261216)

const inv = (name: string): { inv: Fa3Invoice; items: Fa3Item[] } => ({
  inv: {
    kind: 'VAT',
    number: 'FV/1/2026',
    issue_date: '2026-03-29',
    payment_method: 'transfer',
    currency: 'PLN',
    calc_from: 'net',
    seller: { name: `Sprzedawca ${name}`, nip: '5260250274', address: 'ul. Prosta 1', city: 'Warszawa' },
    buyer_id_type: 'NIP',
    buyer_nip: '7010317794',
    buyer_name: `Nabywca ${name}`,
    buyer_address: `ul. ${name} 2`,
    gross_total: 123,
    vat_breakdown: [{ rate: '23', net: 100, vat: 23, gross: 123 }],
    notes: `Uwagi ${name}`,
  },
  items: [{ name: `Usługa ${name}`, quantity: 1, unit_price: 100, vat_rate: '23', net: 100, vat: 23, gross: 123 }],
})

const row = (name: string): VatRow => ({
  lp: 1,
  source: 'app',
  id: 'x',
  doc_number: `FV/${name}`,
  issue_date: '2026-03-29',
  other_date: null,
  ksef_number: null,
  mark: 'BFK',
  country: null,
  counterparty_id: '7010317794',
  counterparty_name: `Kontrahent ${name}`,
  doc_type: null,
  gtu: [],
  k: { K_19: 100, K_20: 23 },
  warnings: [],
})
const register = (name: string): VatRegister => ({
  year: 2026,
  month: 3,
  sales: [row(name)],
  purchases: [{ ...row(name), k: { K_42: 100, K_43: 23 } }],
  salesTotals: {},
  purchaseTotals: {},
  taxDue: 23,
  taxDeductible: 23,
  warnings: [],
})

describe('XML do KSeF i MF: znaki niedozwolone w XML 1.0', () => {
  it('FA(3): miękki enter z Worda w nazwie pozycji – plik poprawny, nazwa czytelna', () => {
    const { inv: i, items } = inv('montaż\u000Bi serwis')
    const xml = buildFa3Xml(i, items, { createdAt: '2026-03-29T10:00:00Z' })
    expect(invalidXmlChars(xml)).toEqual([])
    expect(readInvoiceDoc(xml)?.lines[0].name).toBe('Usługa montaż i serwis')
  })

  it(`FA(3) i JPK_V7: 1000 losowych tekstów (sterujące, RTL, emoji, surogaty) – zero znaków spoza XML 1.0; seed ${SEED}`, () => {
    const parser = new XMLParser({ ignoreAttributes: false })
    const ce = findCounterexample({
      seed: SEED,
      runs: 1000,
      gen: r => nastyString(r, 8) + (r() < 0.2 ? '\uD800' : '') + (r() < 0.2 ? '\uDC00x' : ''),
      prop: name => {
        const { inv: i, items } = inv(name)
        const fa = buildFa3Xml(i, items, { createdAt: '2026-03-29T10:00:00Z' })
        const badFa = invalidXmlChars(fa)
        if (badFa.length) return `FA(3): ${badFa.slice(0, 3).join(', ')}`
        const { xml } = buildJpkV7Xml(
          { nip: '5260250274', kind: 'company', fullName: `Firma ${name}`, email: 'a@b.pl', taxOffice: '1471' },
          {
            variant: 'M',
            year: 2026,
            month: 3,
            purpose: 1,
            register: register(name),
            declarationRegisters: [register(name)],
          },
        )
        const badJpk = invalidXmlChars(xml)
        if (badJpk.length) return `JPK_V7: ${badJpk.slice(0, 3).join(', ')}`
        parser.parse(fa)
        parser.parse(xml)
        return true
      },
    })
    expect(
      ce,
      ce ? `seed ${ce.seed} run ${ce.run}: ${ce.message}\nminimalny tekst: ${JSON.stringify(ce.minimal)}` : '',
    ).toBeNull()
  })
})
