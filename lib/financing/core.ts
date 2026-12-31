import { FIN_T } from './financing-texts'
/**
 * Pożyczki i użyczenia (Rachunki firmy → „Pożyczki i użyczenia”) — część bez bazy danych.
 *
 * Firma dostaje pieniądze nie tylko od klientów: pożyczki od innych firm, użyczenia od udziałowców,
 * wpłaty własne właściciela, dopłaty do kapitału. Każde takie źródło to wpis w rejestrze
 * (company_financing) z umowami (do 5 plików), a operacje z wyciągu są do niego przypięte
 * (bank_transactions.financing_id): wpływ = otrzymane, wydatek = spłata / zwrot.
 */

import { round2 } from '@/lib/utils'

export type FinancingKind = 'loan' | 'lending' | 'own_contribution' | 'capital_contribution' | 'other'
export type LenderType = 'company' | 'shareholder' | 'owner' | 'person' | 'other'
const KIND_KEYS: FinancingKind[] = ['loan', 'lending', 'own_contribution', 'capital_contribution', 'other']

const LENDER_KEYS: LenderType[] = ['company', 'shareholder', 'owner', 'person', 'other']

export const FINANCING_KINDS: { key: FinancingKind; label: string; hint: string }[] = KIND_KEYS.map(key => ({
  key,
  ...FIN_T.kinds[key],
}))

export const LENDER_TYPES: { key: LenderType; label: string }[] = LENDER_KEYS.map(key => ({
  key,
  label: FIN_T.lenders[key],
}))

export const MAX_FINANCING_FILES = 5

export const kindLabel = (k: string | null | undefined) =>
  FINANCING_KINDS.find(x => x.key === k)?.label ?? FIN_T.kinds.other.label
export const lenderTypeLabel = (k: string | null | undefined) =>
  LENDER_TYPES.find(x => x.key === k)?.label ?? FIN_T.lenders.other

export interface Financing {
  id: string
  company_id: string
  kind: FinancingKind
  lender_type: LenderType
  lender_name: string
  lender_nip: string | null
  match_hint: string | null
  agreed_amount: number | null
  interest_rate: number | null
  start_date: string | null
  repay_date: string | null
  notes: string | null
}

export interface FinTx {
  id: string
  booking_date: string
  amount: number
  currency: string | null
  title: string | null
  counterparty_name: string | null
  counterparty_account?: string | null
}

/** Do porównań: małe litery, bez polskich znaków, bez form prawnych i znaków spoza liter/cyfr. */
export function normName(s: string | null | undefined): string {
  return (s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(
      /товариство з обмеженою відповідальністю|фізична особа( |-)?підприємець|приватне підприємство|акціонерне товариство/g,
      ' ',
    )
    .replace(/[^a-z0-9а-яієґ']+/g, ' ')
    .replace(/'/g, '')
    .split(' ')
    .filter(w => w && !UA_FORMS.has(w))
    .join(' ')
}
const UA_FORMS = new Set(['тов', 'фоп', 'пп', 'пат', 'прат', 'ат', 'тзов', 'llc'])

/** Najważniejsze słowa nazwy (bez „the”, krótkich i ogólnych słów). */
function nameWords(s: string | null | undefined): string[] {
  const STOP = new Set(['the', 'вул', 'україна', 'ukraine', 'ua', 'компанія', 'фірма'])
  return normName(s)
    .split(' ')
    .filter(w => w.length >= 3 && !STOP.has(w))
}

/** Czy operacja pasuje do wpisu w rejestrze (nazwa pożyczkodawcy, NIP albo własne słowo z tytułu). */
export function txMatchesFinancing(tx: FinTx, f: Financing): boolean {
  const text = normName(`${tx.counterparty_name ?? ''} ${tx.title ?? ''}`)
  if (!text) return false
  if (f.match_hint && normName(f.match_hint) && text.includes(normName(f.match_hint))) return true
  const nip = (f.lender_nip ?? '').replace(/\D/g, '')
  if ((nip.length === 8 || nip.length === 10) && `${tx.title ?? ''}`.replace(/\D/g, '').includes(nip)) return true
  const words = nameWords(f.lender_name)
  if (!words.length) return false
  const cp = normName(tx.counterparty_name)
  // wszystkie słowa nazwy w kontrahencie (np. „zefir”, „anna kowalska”)
  return words.every(w => cp.includes(w))
}

/** Rodzaj finansowania z tytułu przelewu (null — nie wygląda na finansowanie). */
export function guessKind(title: string | null | undefined): FinancingKind | null {
  const t = normName(title)
  if (!t) return null
  // po normName: bez діакритики (ї → і, й → и), без апострофів; \\b nie działa z cyrylicą → (^| )
  if (/безвідсотков\S* позик\S* засновник|(^| )позик\S* (від )?засновник/.test(t)) return 'lending'
  if (/(^| )позик|поворотн\S* фінансов\S* допомог|(^| )пфд( |$)/.test(t)) return 'loan'
  if (/внес\S* (до|в) статутн\S* капітал|збільшенн\S* статутн\S* капітал/.test(t)) return 'capital_contribution'
  if (/внес\S* власник|поповненн\S* рахунк\S* (від )?власник|власн\S* кошт\S* власник/.test(t))
    return 'own_contribution'
  return null
}

export interface FinancingSuggestion {
  financing_id: string | null
  lender_name: string | null
  kind: FinancingKind | null
  reason: string
  /** pewne trafienie: ta sama osoba / firma i tytuł mówi o pożyczce, użyczeniu, spłacie albo zawiera słowo z wpisu — można przypiąć automatycznie */
  confident: boolean
}

const REPAY = /(^| )(поверненн|повернут|погашенн|погашен)/

/** Podpowiedź dla nieprzypiętej operacji: wpis z rejestru albo „nowa pożyczka / użyczenie”. */
export function suggestFor(tx: FinTx, list: Financing[]): FinancingSuggestion | null {
  const hits = list.filter(f => txMatchesFinancing(tx, f))
  const guessed = guessKind(tx.title)
  const title = normName(tx.title)
  if (hits.length) {
    // przy kilku wpisach od tej samej osoby — ten, którego rodzaj zgadza się z tytułem
    const best = hits.find(h => guessed && h.kind === guessed) ?? hits[0]
    const hinted = !!best.match_hint && !!normName(best.match_hint) && title.includes(normName(best.match_hint))
    if (tx.amount < 0) {
      // wydatek do tej osoby to spłata tylko wtedy, gdy tytuł o tym mówi (nie wynagrodzenie, nie zakup)
      if (!guessed && !REPAY.test(title) && !hinted) return null
      return {
        financing_id: best.id,
        lender_name: best.lender_name,
        kind: best.kind,
        reason: FIN_T.reasonRepay,
        confident: true,
      }
    }
    // wpływ od tej osoby: pewny przy „pożyczka/użyczenie…” w tytule; „zwrot, pomyłka” zostaje do decyzji
    const confident = hinted || (!!guessed && !REPAY.test(title))
    return {
      financing_id: best.id,
      lender_name: best.lender_name,
      kind: best.kind,
      reason: FIN_T.reasonSame,
      confident,
    }
  }
  if (guessed && tx.amount > 0)
    return {
      financing_id: null,
      lender_name: tx.counterparty_name,
      kind: guessed,
      reason: FIN_T.reasonTitle(kindLabel(guessed).toLowerCase()),
      confident: false,
    }
  return null
}

export interface FinancingBalance {
  received: number
  repaid: number
  /** ile jeszcze do oddania (otrzymane − spłacone) */
  outstanding: number
}

export function balanceOf(txs: { amount: number }[]): FinancingBalance {
  const received = round2(txs.filter(t => t.amount > 0).reduce((s, t) => s + t.amount, 0))
  const repaid = round2(txs.filter(t => t.amount < 0).reduce((s, t) => s - t.amount, 0))
  return { received, repaid, outstanding: round2(received - repaid) }
}
