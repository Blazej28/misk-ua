import { describe, expect, it } from 'vitest'
import { readInvoiceDoc, parseFa3 } from '@/lib/invoice-doc'
import { buildFa3Xml, type Fa3Invoice, type Fa3Item } from '@/lib/invoicing/fa3-xml'
import { calcInvoice } from '@/lib/invoicing/calc'
import { getVatRate } from '@/lib/invoicing/vat'
import {
  chance,
  findCounterexample,
  int,
  mulberry32,
  nastyString,
  pick,
  seedFromEnv,
  shrinkString,
  type Rng,
} from './fuzz-helpers'

/**
 * jeden model treści faktury (lib/invoice-doc, #172).
 * 1) readInvoiceDoc nie rzuca wyjątku na żadnym wejściu (uszkodzony, niekompletny, wrogi XML).
 * 2) Faktura zbudowana przez buildFa3Xml i odczytana przez readInvoiceDoc ma te same sumy grup P_13/P_14/P_14_W,
 *    P_15, walutę, kurs i liczbę wierszy (warstwa zapisu i odczytu się nie rozjechały).
 */

const SEED = seedFromEnv(20261216)

const VALID_FA = `<?xml version="1.0" encoding="UTF-8"?>
<Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/"><Naglowek><KodFormularza kodSystemowy="FA (3)" wersjaSchemy="1-0E">FA</KodFormularza></Naglowek>
<Podmiot1><DaneIdentyfikacyjne><NIP>5260250274</NIP><Nazwa>Sprzedawca</Nazwa></DaneIdentyfikacyjne></Podmiot1>
<Podmiot2><DaneIdentyfikacyjne><NIP>7010317794</NIP><Nazwa>Nabywca</Nazwa></DaneIdentyfikacyjne></Podmiot2>
<Fa><KodWaluty>EUR</KodWaluty><P_1>2026-03-29</P_1><P_2>FV/1/03/2026</P_2><P_6>2026-03-28</P_6>
<P_13_1>100.00</P_13_1><P_14_1>23.00</P_14_1><P_14_1W>98.90</P_14_1W><P_13_7>50.00</P_13_7><P_15>173.00</P_15>
<KursWalutyZ>4.3000</KursWalutyZ>
<Adnotacje><P_16>2</P_16><P_17>2</P_17><P_18>2</P_18><P_18A>1</P_18A><Zwolnienie><P_19>1</P_19><P_19A>art. 43 ust. 1 pkt 37</P_19A></Zwolnienie></Adnotacje>
<RodzajFaktury>VAT</RodzajFaktury>
<FaWiersz><NrWierszaFa>1</NrWierszaFa><P_7>Usługa</P_7><P_8B>1</P_8B><P_9A>100</P_9A><P_11>100.00</P_11><P_12>23</P_12></FaWiersz>
<FaWiersz><NrWierszaFa>2</NrWierszaFa><P_7>Ubezpieczenie</P_7><P_8B>1</P_8B><P_9A>50</P_9A><P_11>50.00</P_11><P_12>zw</P_12></FaWiersz>
<Platnosc><TerminPlatnosci><Termin>2026-04-12</Termin></TerminPlatnosci><FormaPlatnosci>6</FormaPlatnosci></Platnosc>
</Fa></Faktura>`

/** Mutacje XML: ucięcie, usunięcie/zdublowanie fragmentu, wstawienie śmieci, zamiana znaków specjalnych. */
function mutate(r: Rng, xml: string): string {
  let s = xml
  const n = int(r, 1, 6)
  for (let i = 0; i < n; i++) {
    const a = int(r, 0, s.length)
    const b = Math.min(s.length, a + int(r, 0, 60))
    switch (int(r, 0, 6)) {
      case 0:
        s = s.slice(0, a) // ucięty plik
        break
      case 1:
        s = s.slice(0, a) + s.slice(b) // brak fragmentu
        break
      case 2:
        s = s.slice(0, a) + s.slice(a, b) + s.slice(a) // zdublowany fragment (powtórzone pola → tablice)
        break
      case 3:
        s = s.slice(0, a) + nastyString(r, 3) + s.slice(a)
        break
      case 4:
        s = s.slice(0, a) + pick(r, ['<', '>', '&', '</Fa>', '<Fa>', '<![CDATA[', ']]>', '<!--', '-->']) + s.slice(b)
        break
      case 5:
        s = s.replace(/(\d)\.(\d)/, '$1,$2') // przecinek dziesiętny
        break
      default:
        s = s.slice(0, a) + `<P_13_1 x="1">${pick(r, ['1e400', 'NaN', '-0', '1,5', ''])}</P_13_1>` + s.slice(a)
    }
  }
  return s
}

describe('readInvoiceDoc – fuzzing uszkodzonych plików (seed w nazwie testu)', () => {
  it(`nie rzuca wyjątku i nie zwraca NaN/Infinity w kwotach – 3000 mutacji, seed ${SEED}`, () => {
    const ce = findCounterexample({
      seed: SEED,
      runs: 3000,
      gen: r => (chance(r, 0.1) ? nastyString(r, 20) : mutate(r, VALID_FA)),
      prop: xml => {
        const d = readInvoiceDoc(xml)
        if (d === null) return true
        const nums = [
          ...Object.values(d.sums).flatMap(s => [s.net, s.vat, s.vatHome ?? 0]),
          ...d.vatRows.flatMap(v => [v.net, v.vat]),
          d.totalGross ?? 0,
          d.fxRate ?? 0,
          ...(d.payment?.partial ?? []).map(p => p.amount),
        ]
        const bad = nums.filter(n => !Number.isFinite(n))
        return bad.length ? `kwoty nieliczbowe: ${bad.join(', ')}` : true
      },
      shrink: shrinkString,
    })
    expect(
      ce,
      ce ? `seed ${ce.seed} run ${ce.run}: ${ce.message}\nminimalny XML: ${JSON.stringify(ce.minimal)}` : '',
    ).toBeNull()
  })

  it('wrogie konstrukcje: encje zewnętrzne, __proto__, „billion laughs”, 50 tys. wierszy – bez wyjątku i w rozsądnym czasie', () => {
    const lol =
      '<?xml version="1.0"?><!DOCTYPE l [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;"><!ENTITY d "&c;&c;&c;&c;&c;&c;&c;&c;&c;&c;"><!ENTITY e "&d;&d;&d;&d;&d;&d;&d;&d;&d;&d;">]><Faktura><Fa><P_2>&e;</P_2></Fa></Faktura>'
    const ext =
      '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><Faktura><Fa><P_2>&e;</P_2></Fa></Faktura>'
    const proto = '<Faktura><Fa><__proto__><P_2>x</P_2></__proto__><P_2>FV/1</P_2></Fa></Faktura>'
    const many =
      '<Faktura><Fa>' + '<FaWiersz><P_7>x</P_7><P_11>1.00</P_11></FaWiersz>'.repeat(50_000) + '</Fa></Faktura>'
    const t0 = Date.now()
    for (const x of [lol, ext, proto, many]) expect(() => readInvoiceDoc(x)).not.toThrow()
    expect(Date.now() - t0).toBeLessThan(5000)
    // Encja zewnętrzna nie jest rozwijana (brak odczytu plików serwera)
    expect(JSON.stringify(readInvoiceDoc(ext) ?? {})).not.toContain('root:')
    // „Billion laughs”: rozwinięcie ograniczone – bez wielomegabajtowego numeru
    expect((readInvoiceDoc(lol)?.number ?? '').length).toBeLessThan(1_000_000)
  })

  it('przykład z ręcznie policzonymi wartościami: sumy grup, kurs, termin, adnotacje', () => {
    const d = parseFa3(VALID_FA)
    expect(d.currency).toBe('EUR')
    expect(d.sums['1']).toEqual({ net: 100, vat: 23, vatHome: 98.9 })
    expect(d.sums['7']).toEqual({ net: 50, vat: 0, vatHome: null })
    expect(d.totalGross).toBe(173)
    expect(d.fxRate).toBe(4.3)
    expect(d.payment?.dueDates).toEqual(['2026-04-12'])
    expect(d.annotations.splitPayment).toBe(true)
    expect(d.annotations.exemption).toEqual({ type: 'ustawa', basis: 'art. 43 ust. 1 pkt 37' })
    expect(d.lines.map(l => l.rate)).toEqual(['23', 'zw'])
  })
})

// ------------------------------------------------------------------ zapis → odczyt

const RATES = ['23', '8', '5', '0 KR', '0 WDT', '0 EX', 'zw', 'np I', 'np II', 'oo', 'OSS 19', 'OSS 21']
const CURRENCIES = ['PLN', 'EUR', 'USD', 'CHF', 'GBP', 'JPY', 'HUF']

function genInvoice(r: Rng): { inv: Fa3Invoice; items: Fa3Item[] } {
  const currency = pick(r, CURRENCIES)
  const oss = chance(r, 0.1)
  const n = int(r, 1, 8)
  const calcFrom = chance(r, 0.3) ? 'gross' : 'net'
  const raw = Array.from({ length: n }, () => ({
    name: `Pozycja ${int(r, 1, 999)} ${pick(r, ['Zażółć', 'שלום', '😀', 'é', 'A&B <C>', '"cytat"'])}`,
    quantity: pick(r, [1, 2, 0.5, 1.25, 1000, int(r, 1, 50)]),
    unit_price: pick(r, [0.01, 0.99, 99.99, 1234.56, int(r, 1, 10_000_000) / 100, -50]),
    discount_pct: pick(r, [0, 0, 5, 12.5, 100]),
    vat_rate: oss
      ? pick(r, ['OSS 19', 'OSS 21'])
      : pick(
          r,
          RATES.filter(x => !x.startsWith('OSS')),
        ),
  }))
  const rate = currency === 'PLN' ? null : pick(r, [4.3215, 3.9876, 0.0265, 0.010812, 5.0123])
  const c = calcInvoice(raw, calcFrom, rate)
  const items: Fa3Item[] = raw.map((it, i) => ({ ...it, ...c.items[i] }))
  const inv: Fa3Invoice = {
    kind: 'VAT',
    number: `FV/${int(r, 1, 999)}/2026`,
    issue_date: '2026-03-29',
    sale_date: '2026-03-28',
    payment_method: 'transfer',
    currency,
    exchange_rate: rate,
    calc_from: calcFrom,
    seller: { name: 'Sprzedawca', nip: '5260250274', address: 'ul. Prosta 1', city: 'Warszawa' },
    buyer_id_type: 'NIP',
    buyer_nip: '7010317794',
    buyer_name: 'Nabywca',
    gross_total: c.gross_total,
    vat_breakdown: c.breakdown,
    exemption_basis: 'art. 43 ust. 1 pkt 37',
  }
  return { inv, items }
}

describe('buildFa3Xml → readInvoiceDoc: zapis i odczyt zgodne', () => {
  it(`1500 losowych faktur (waluty z JPY/HUF, stawki 23…oo, OSS, od netto i brutto), seed ${SEED + 1}`, () => {
    const ce = findCounterexample({
      seed: SEED + 1,
      runs: 1500,
      gen: genInvoice,
      prop: ({ inv, items }) => {
        const xml = buildFa3Xml(inv, items, { createdAt: '2026-03-29T10:00:00Z' })
        const d = readInvoiceDoc(xml)
        if (!d) return 'readInvoiceDoc = null dla faktury z buildFa3Xml'
        if (d.currency !== inv.currency) return `waluta ${d.currency}`
        if (d.lines.length !== items.length) return `wierszy ${d.lines.length} ≠ ${items.length}`
        // Sumy grup niezależnie z rozbicia (centy, bez float)
        const exp = new Map<string, { net: number; vat: number; pln: number }>()
        for (const b of inv.vat_breakdown) {
          const g = getVatRate(b.rate).group
          const e = exp.get(g) ?? { net: 0, vat: 0, pln: 0 }
          e.net += Math.round(b.net * 100)
          e.vat += Math.round(b.vat * 100)
          e.pln += Math.round((b.vat_pln ?? 0) * 100)
          exp.set(g, e)
        }
        for (const [g, e] of exp) {
          const got = d.sums[g]
          if (!got) return `brak grupy ${g}`
          if (Math.round(got.net * 100) !== e.net) return `P_13_${g}: ${got.net} ≠ ${e.net / 100}`
          const taxed = ['1', '2', '3', '4', '5'].includes(g)
          if (taxed && Math.round(got.vat * 100) !== e.vat) return `P_14_${g}: ${got.vat} ≠ ${e.vat / 100}`
          if (taxed && g !== '5' && inv.currency !== 'PLN' && Math.round((got.vatHome ?? NaN) * 100) !== e.pln)
            return `P_14_${g}W: ${got.vatHome} ≠ ${e.pln / 100}`
        }
        if (Object.keys(d.sums).length !== exp.size) return `nadmiarowe grupy: ${Object.keys(d.sums)}`
        if (Math.round((d.totalGross ?? NaN) * 100) !== Math.round(Number(inv.gross_total) * 100))
          return `P_15 ${d.totalGross} ≠ ${inv.gross_total}`
        // Nazwy pozycji przechodzą bez zmian (Unicode, znaki XML)
        for (let i = 0; i < items.length; i++) if (d.lines[i].name !== items[i].name) return `nazwa ${i}`
        return true
      },
    })
    expect(
      ce,
      ce ? `seed ${ce.seed} run ${ce.run}: ${ce.message}\n${JSON.stringify(ce.minimal).slice(0, 2000)}` : '',
    ).toBeNull()
  })
})
