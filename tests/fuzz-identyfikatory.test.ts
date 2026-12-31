import { describe, expect, it } from 'vitest'
import { isValidAccount, isValidNip, isValidPesel, isValidRegon } from '@/lib/country/pl/identifiers'
import { findCounterexample, int, mulberry32, nastyString, seedFromEnv, type Rng } from './fuzz-helpers'

/**
 * walidatory NIP, PESEL, REGON i rachunku (NRB/IBAN) względem
 * NIEZALEŻNEJ implementacji sum kontrolnych (wagi z rozporządzeń / ISO 13616, BigInt mod 97).
 * Właściwości: poprawny numer przechodzi w każdym zapisie (spacje, kreski, „PL”), każda pojedyncza zmiana cyfry
 * i (NIP, IBAN) każda zamiana sąsiednich różnych cyfr jest wykrywana, cyfry Unicode i śmieci nie przechodzą
 * i nie rzucają wyjątku.
 */

const SEED = seedFromEnv(20261216)
const digits = (r: Rng, n: number) => Array.from({ length: n }, () => String(int(r, 0, 9))).join('')

/** NIP: wagi 6 5 7 2 3 4 5 6 7, suma mod 11, 10 = numer nie istnieje. */
function refNip(r: Rng): string {
  for (;;) {
    const b = digits(r, 9)
    const c = [6, 5, 7, 2, 3, 4, 5, 6, 7].reduce((s, w, i) => s + w * Number(b[i]), 0) % 11
    if (c !== 10) return b + c
  }
}
/** PESEL: wagi 1 3 7 9 1 3 7 9 1 3, cyfra = (10 − suma mod 10) mod 10. */
function refPesel(r: Rng): string {
  const b = digits(r, 10)
  const s = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3].reduce((a, w, i) => a + w * Number(b[i]), 0)
  return b + ((10 - (s % 10)) % 10)
}
/** NRB: 2 cyfry kontrolne + 24 cyfry; IBAN PL: 98 − (BBAN + „2521” + „00”) mod 97. */
function refNrb(r: Rng): string {
  const bban = digits(r, 24)
  const cd = BigInt(98) - (BigInt(bban + '252100') % BigInt(97))
  return String(cd).padStart(2, '0') + bban
}

describe('identyfikatory – właściwości', () => {
  it(`poprawne numery z niezależnego generatora przechodzą w różnych zapisach; seed ${SEED}`, () => {
    const r = mulberry32(SEED)
    for (let i = 0; i < 3000; i++) {
      const nip = refNip(r)
      const pesel = refPesel(r)
      const nrb = refNrb(r)
      expect(isValidNip(nip), nip).toBe(true)
      expect(isValidNip(`PL ${nip.slice(0, 3)}-${nip.slice(3, 6)}-${nip.slice(6, 8)}-${nip.slice(8)}`)).toBe(true)
      expect(isValidPesel(pesel), pesel).toBe(true)
      expect(isValidAccount(nrb), nrb).toBe(true)
      expect(isValidAccount(`PL${nrb}`)).toBe(true)
      expect(isValidAccount(`pl ${nrb.replace(/(.{4})/g, '$1 ')}`)).toBe(true)
    }
  })

  it(`każda zmiana jednej cyfry jest wykrywana (NIP, PESEL, NRB); zamiana sąsiednich różnych cyfr – NIP i NRB; seed ${SEED + 1}`, () => {
    const ce = findCounterexample({
      seed: SEED + 1,
      runs: 3000,
      gen: r => ({ nip: refNip(r), pesel: refPesel(r), nrb: refNrb(r), pos: int(r, 0, 25), d: int(r, 1, 9) }),
      prop: ({ nip, pesel, nrb, pos, d }) => {
        const sub = (s: string, p: number) => s.slice(0, p) + ((Number(s[p]) + d) % 10) + s.slice(p + 1)
        const swap = (s: string, p: number) => s.slice(0, p) + s[p + 1] + s[p] + s.slice(p + 2)
        if (isValidNip(sub(nip, pos % 10))) return `NIP ${nip} → ${sub(nip, pos % 10)}`
        if (isValidPesel(sub(pesel, pos % 11))) return `PESEL ${pesel} → ${sub(pesel, pos % 11)}`
        if (isValidAccount(sub(nrb, pos))) return `NRB ${nrb} → ${sub(nrb, pos)}`
        const pn = pos % 9
        if (nip[pn] !== nip[pn + 1] && pn < 8 && isValidNip(swap(nip, pn)))
          return `NIP zamiana ${nip} → ${swap(nip, pn)}`
        const pa = pos % 25
        if (nrb[pa] !== nrb[pa + 1] && isValidAccount(swap(nrb, pa))) return `NRB zamiana ${nrb} → ${swap(nrb, pa)}`
        return true
      },
    })
    expect(ce, ce ? `seed ${ce.seed} run ${ce.run}: ${ce.message}` : '').toBeNull()
  })

  it(`śmieci, Unicode (cyfry arabskie, pełnej szerokości), bardzo długie teksty – false i bez wyjątku; seed ${SEED + 2}`, () => {
    const ce = findCounterexample({
      seed: SEED + 2,
      runs: 5000,
      gen: r => nastyString(r, 10),
      prop: s => {
        const v = [isValidNip(s), isValidPesel(s), isValidRegon(s), isValidAccount(s)]
        if (v.some(x => typeof x !== 'boolean')) return 'nie boolean'
        // tekst bez 9+ cyfr ASCII nie może być poprawnym identyfikatorem
        if ((s.match(/[0-9]/g) ?? []).length < 9 && v.some(Boolean)) return `przyjęto ${JSON.stringify(s)}`
        return true
      },
    })
    expect(ce, ce ? `seed ${ce.seed} run ${ce.run}: ${ce.message}` : '').toBeNull()
    expect(isValidNip('５２６０２５０２７４')).toBe(false) // pełna szerokość
    expect(isValidNip('٥٢٦٠٢٥٠٢٧٤')).toBe(false) // cyfry arabskie
    expect(isValidNip(null)).toBe(false)
    expect(isValidAccount('PL61 1090 1014 0000 0712 1981 2874')).toBe(true)
    expect(isValidAccount('DE89 3704 0044 0532 0130 00')).toBe(true) // przykład IBAN z ISO 13616
    expect(isValidAccount('GB82 WEST 1234 5698 7654 32')).toBe(true)
    expect(isValidAccount('GB82 WEST 1234 5698 7654 33')).toBe(false)
    expect(isValidPesel('44051401359')).toBe(true)
    expect(isValidPesel('44051401358')).toBe(false)
  })
})
