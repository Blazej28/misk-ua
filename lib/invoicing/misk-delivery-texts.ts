import { APP_LOCALE } from '@/lib/country'

/**
 * Teksty kraju dla faktur dostarczanych między firmami w MiSK (sprzedaż firmy A → Zakupy firmy B).
 * PL: faktury z KSeF; w SK/UA ten plik ma teksty po słowacku / ukraińsku.
 */

const money = (v: number, currency: string) =>
  `${v.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency === 'UAH' ? 'грн' : currency}`
const day = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : null)

/** PL: podgląd w Zakupach nabywcy z pełnego XML FA(3) faktury sprzedawcy (z rachunkiem, adresami). */
export const MD_FULL_XML = false
export const MD_LOCALE = 'uk-UA'

export const MD_T = {
  /** Etykieta źródła na liście Zakupów i w historii */
  sourceLabel: 'MiSK',
  sourceLong: 'від фірми в MiSK',
  historyAction: 'Доставлений з MiSK (виписаний постачальником у програмі)',
  detailNote: (seller: string) => `Рахунок виписаний у MiSK фірмою ${seller} – надійшов сюди одразу.`,
  detailNumber: 'Виписаний у MiSK',
  detailFooter: 'Рахунок виписаний постачальником у MiSK і доставлений автоматично.',

  newTitle: (seller: string, correction: boolean) =>
    correction ? `Коригування рахунку від ${seller}` : `Новий рахунок від ${seller} до оплати`,
  newBody: (o: {
    number: string
    gross: number
    currency: string
    due: string | null
    paid: boolean
    correction: boolean
    corrected: string | null
  }) =>
    [
      o.correction
        ? `Коригування ${o.number}${o.corrected ? ` до рахунку ${o.corrected}` : ''}: ${money(o.gross, o.currency)}.`
        : `Рахунок ${o.number} на ${money(o.gross, o.currency)}${o.paid ? ' (оплачений під час виписки)' : o.due ? `, термін оплати ${day(o.due)}` : ''}.`,
      'Постачальник виписав його в MiSK – він уже в Рахунки → Закупівлі, нічого не треба завантажувати чи пересилати.',
    ].join(' '),
  whatsapp: (
    seller: string,
    company: string,
    number: string,
    gross: number,
    currency: string,
    due: string | null,
    correction: boolean,
  ) =>
    correction
      ? `🧾 ${company}: коригування рахунку від ${seller} (${number}, ${money(gross, currency)}) уже в Закупівлях у MiSK.`
      : `🧾 ${company}: новий рахунок від ${seller} – ${number} на ${money(gross, currency)}${due ? `, термін ${day(due)}` : ''}. Він уже в Закупівлях у MiSK (до оплати).`,

  cancelTitle: (seller: string) => `${seller} скасував рахунок`,
  cancelRemoved: (number: string) => `Постачальник скасував рахунок ${number}, його видалено із Закупівель.`,
  cancelKept: (number: string) =>
    `Постачальник скасував рахунок ${number}, але в Закупівлях він уже оплачений, проведений або погоджений – залишається. Перевірте його й за потреби видаліть або попросіть постачальника про коригування.`,
  cancelNote: (when: string) => `Скасований постачальником у MiSK (${when}).`,
  correctionLine: (nr: string | null) => (nr ? `Коригування рахунку ${nr}` : 'Коригування рахунку'),
  accountLabel: 'Рахунок для оплати (IBAN)',
  updatedNote: 'Постачальник виправив рахунок у MiSK після доставки – дані оновлено.',
} as const
