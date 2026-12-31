import { healthRyczaltAmounts, type PitParams } from '@/lib/pit/params'
import { fpFsRates, legalRule } from '@/lib/legal/rules'

/**
 * Blokady pliku KEDU i kwoty ZUS dla klienta, gdy deklaracja zależy od parametrów niepotwierdzonych
 * (reguły ZDROW-RYCZ-2027 i FP-FS-2027 w lib/legal/rules.ts). Podgląd kwot zostaje – jako symulacja.
 */
export function keduParamBlockers(o: {
  year: number
  /** forma opodatkowania właściciela JDG (null – brak właściciela w deklaracji) */
  ownerForm: string | null
  /** parametry miesiąca rozliczenia */
  params: PitParams
  /** czy w deklaracji jest składka na Fundusz Pracy i FS */
  fpUsed: boolean
  /** stawkę FP i FS potwierdził administrator (lib/legal/confirmations.ts) */
  fpConfirmed?: boolean
}): string[] {
  const out: string[] = []
  if (o.ownerForm === 'ryczalt') {
    const hr = healthRyczaltAmounts(o.params, { simulate: true })
    if (hr.simulated || !hr.amounts)
      out.push(`${hr.note ?? `Składka zdrowotna na ryczałcie: brak kwot na ${o.year} r.`} Podgląd to symulacja.`)
  }
  const fp = fpFsRates(o.year)
  if (o.fpUsed && fp.status !== 'VERIFIED' && !o.fpConfirmed)
    out.push(
      `Fundusz Pracy i Fundusz Solidarnościowy ${o.year}: ${legalRule('FP-FS-2027')?.value ?? 'stawka tymczasowa'} – ustawa budżetowa na ${o.year} r. nie jest jeszcze opublikowana w Dzienniku Ustaw. Kwoty FP to symulacja; plik KEDU i kwotę dla klienta utworzysz po publikacji, gdy administrator programu potwierdzi stawkę w Kadry → „Ustawienia wynagrodzeń”.`,
    )
  return out
}

/**
 * Kwota ZUS właściciela z „Rozliczenia miesiąca” policzona na wartościach nieoficjalnych – powód (null = kwota pewna).
 * Takiej kwoty nie wysyłamy klientowi (audyt 20.12.2026, AR5-N02); wpisana ręcznie przez księgową przechodzi.
 */
export function simulatedZusReason(o: {
  year: number
  ryczalt: boolean
  healthSimulated: boolean
  fp: number
  fpConfirmed: boolean
}): string | null {
  const why: string[] = []
  if (o.ryczalt && o.healthSimulated) why.push('składka zdrowotna na ryczałcie czeka na komunikat GUS')
  if (o.fp > 0 && fpFsRates(o.year).status !== 'VERIFIED' && !o.fpConfirmed)
    why.push(`stawka Funduszu Pracy na ${o.year} r. czeka na publikację ustawy budżetowej`)
  return why.length ? why.join(', ') : null
}

export const SIMULATED_ZUS_SEND_ERROR =
  'Kwota ZUS to symulacja, więc nie wyślemy jej klientowi. Wpisz kwotę z ZUS ręcznie albo użyj „Zapisz” i wyślij po ogłoszeniu stawek.'
