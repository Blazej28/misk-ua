import { buildKedu, payerBlock, type Payer } from './kedu'

/**
 * ZUS IWA – roczna informacja o danych do ustalenia składki na ubezpieczenie wypadkowe (za rok kalendarzowy, do 31 stycznia
 * następnego roku; gdy 31 stycznia wypada w weekend, ZUS przyjmuje ją do najbliższego poniedziałku).
 * Składa ją płatnik, który przez cały rok i co najmniej 1 dzień stycznia był zgłoszony jako płatnik, zgłaszał do ubezpieczenia
 * wypadkowego średnio co najmniej 10 osób i był w REGON na 31 grudnia.
 * Przeciętna liczba ubezpieczonych: suma osób z ubezpieczeniem wypadkowym w każdym miesiącu (każda osoba raz) / 12,
 * zaokrąglona do pełnych jedności.
 */

export interface IwaInput {
  year: number
  payer: Payer
  /** przeciętna liczba ubezpieczonych (blok III) */
  averageInsured: number
  /** PKD przeważającej działalności z REGON, np. 6201Z */
  pkd: string
  /** poszkodowani w wypadkach przy pracy ogółem */
  injured: number
  /** w tym w wypadkach śmiertelnych i ciężkich */
  seriousInjured: number
  /** zatrudnieni w warunkach zagrożenia na koniec roku */
  hazardous: number
  filledOn: string
}

const int = (n: number) => String(Math.max(0, Math.round(Number(n) || 0)))

/** PKD do formularza: 4 cyfry i litera, bez kropek (62.01.Z → 6201Z). */
export function iwaPkd(v: string | null | undefined): string | null {
  const s = (v ?? '').toUpperCase().replace(/[\s.]/g, '')
  return /^\d{4}[A-Z]?$/.test(s) ? s : null
}

/** Przeciętna liczba ubezpieczonych: suma miesięcznych liczb / 12, zaokrąglona (0,5 w górę). */
export function iwaAverage(monthly: number[]): number {
  const sum = monthly.reduce((a, n) => a + (Number(n) || 0), 0)
  return Math.floor(sum / 12 + 0.5 + 1e-9)
}

/** Termin złożenia IWA za rok: 31 stycznia następnego roku, w weekend przesunięty na poniedziałek. */
export function iwaDeadline(year: number): string {
  const d = new Date(Date.UTC(year + 1, 0, 31))
  const dow = d.getUTCDay()
  if (dow === 6) d.setUTCDate(d.getUTCDate() + 2)
  if (dow === 0) d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

/** Czy płatnik musi złożyć IWA: co najmniej 1 ubezpieczony w każdym miesiącu i średnio co najmniej 10. */
export function iwaRequired(monthly: number[]): { required: boolean; reason: string } {
  const avg = iwaAverage(monthly)
  const empty = monthly.length < 12 ? 12 - monthly.length : monthly.filter(n => !(n > 0)).length
  if (empty)
    return {
      required: false,
      reason: `W ${empty} ${empty === 1 ? 'miesiącu' : 'miesiącach'} nie było nikogo z ubezpieczeniem wypadkowym – IWA nie trzeba składać.`,
    }
  if (avg < 10)
    return { required: false, reason: `Przeciętnie ${avg} ubezpieczonych (mniej niż 10) – IWA nie trzeba składać.` }
  return { required: true, reason: `Przeciętnie ${avg} ubezpieczonych – IWA trzeba złożyć.` }
}

export function validateIwa(i: IwaInput): string[] {
  const err: string[] = []
  if (!/^\d{10}$/.test((i.payer.nip ?? '').replace(/\D/g, ''))) err.push('Firma nie ma poprawnego NIP (10 cyfr)')
  if (!i.payer.shortName.trim()) err.push('Brak nazwy firmy')
  if (!iwaPkd(i.pkd)) err.push('Wpisz kod PKD przeważającej działalności z REGON (np. 6201Z)')
  if (!(i.averageInsured > 0)) err.push('Przeciętna liczba ubezpieczonych musi być większa od zera')
  if (Number(i.seriousInjured) > Number(i.injured))
    err.push('Poszkodowanych w wypadkach ciężkich i śmiertelnych nie może być więcej niż wszystkich poszkodowanych')
  if (!(i.year >= 2003 && i.year <= 2100)) err.push('Nieprawidłowy rok')
  return err
}

/** Dokument ZUSIWA (blok I: identyfikator 01 i rok, II płatnik, III liczba ubezpieczonych, IV dane do kategorii ryzyka, VI data). */
export function buildIwa(i: IwaInput, idDokumentu = 1): string {
  const pkd = iwaPkd(i.pkd) ?? ''
  return (
    `<ZUSIWA id_dokumentu="${idDokumentu}">` +
    `<I><p1><p1>01</p1><p2>${i.year}</p2></p1></I>` +
    `<II>${payerBlock(i.payer)}</II>` +
    `<III><p1>${int(i.averageInsured)}</p1></III>` +
    `<IV><p1>${pkd}</p1><p2>${int(i.injured)}</p2><p3>${int(i.seriousInjured)}</p3><p4>${int(i.hazardous)}</p4></IV>` +
    `<VI><p1>${i.filledOn}</p1></VI>` +
    '</ZUSIWA>'
  )
}

export const buildIwaFile = (i: IwaInput) => buildKedu([buildIwa(i)])

export const iwaFileName = (year: number, nip: string) => `IWA_${year}_${(nip ?? '').replace(/\D/g, '')}.xml`
