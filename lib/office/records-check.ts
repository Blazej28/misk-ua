import {
  ACCOUNTING_RECORDS_LABELS,
  LEGAL_FORM_LABELS,
  defaultRecordsFor,
  isLegalForm,
  mustKeepBooks,
  normalizeTaxForm,
  recordsFor,
  type AccountingRecords,
  type LegalForm,
} from '@/lib/tax-forms'

/**
 * „Перевірити форму обліку” в картці клієнта.
 * Юридичні особи завжди ведуть бухгалтерський облік (Закон № 996-XIV); ФОП бухгалтерського обліку не веде:
 * на загальній системі – типова форма обліку доходів і витрат (п. 177.10 ПКУ), на єдиному податку – облік доходів
 * (п. 296.1 ПКУ). Ліміту доходу, після якого ФОП мусить перейти на бухгалтерський облік, немає.
 */

export interface RecordsCheck {
  /** Forma ewidencji, którą firma powinna mieć w bieżącym roku */
  required: AccountingRecords | null
  /** Czy obecna forma w kartotece się zgadza */
  ok: boolean
  /** Uzasadnienie (zdania do pokazania księgowej) */
  lines: string[]
  /** Ostrzeżenie na przyszły rok (w UA nieużywane – brak limitu przychodów) */
  nextYear?: string
}

export function checkRecords(company: {
  legal_form?: string | null
  tax_form?: string | null
  accounting_records?: string | null
}): RecordsCheck {
  const legal = isLegalForm(company.legal_form) ? (company.legal_form as LegalForm) : null
  const tax = normalizeTaxForm(company.tax_form)
  const current = (company.accounting_records ?? null) as AccountingRecords | null

  if (mustKeepBooks(legal))
    return {
      required: 'pelna_ksiegowosc',
      ok: current === 'pelna_ksiegowosc',
      lines: [`${LEGAL_FORM_LABELS[legal!]}: юридична особа завжди веде повний бухгалтерський облік.`],
    }

  const required = defaultRecordsFor(legal, tax)
  if (!required)
    return {
      required: null,
      ok: true,
      lines: ['Спочатку вкажіть систему оподаткування: від неї залежить форма обліку.'],
    }
  return {
    required,
    ok: current != null && recordsFor(legal, tax).includes(current),
    lines: [
      tax === 'ryczalt'
        ? 'Платник єдиного податку веде облік доходів у довільній формі (3 група з ПДВ – доходів і витрат).'
        : `Для цієї системи оподаткування: ${ACCOUNTING_RECORDS_LABELS[required].toLowerCase()}.`,
    ],
  }
}
