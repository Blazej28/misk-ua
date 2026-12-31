/** Odpowiedzi MiSKI na WhatsAppie o komplecie dokumentów miesiąca (PL). */

import { monthLabelLower } from '@/lib/months'
/** Відповіді MiSKA у WhatsApp про комплект документів за місяць (UA). */

const MONTHS = [
  'січень',
  'лютий',
  'березень',
  'квітень',
  'травень',
  'червень',
  'липень',
  'серпень',
  'вересень',
  'жовтень',
  'листопад',
  'грудень',
]

/** "2026-11" → "листопад 2026" */
export function monthNameUa(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return MONTHS[m - 1] ? `${MONTHS[m - 1]} ${y}` : month
}

const list = (items: string[], max = 5) =>
  items.slice(0, max).join(', ') + (items.length > max ? ` і ще ${items.length - max}` : '')

export const MONTH_CONFIRM_WA = {
  noCompany:
    'Не бачу компанії, прив’язаної до вашого облікового запису. Додайте компанію в застосунку MiSK або попросіть власника про запрошення.',
  whichCompany: (names: string[]) => `Якої компанії стосується комплект документів? Напишіть назву: ${list(names, 8)}.`,
  noAccess: (company: string) =>
    `Комплект документів компанії ${company} підтверджує особа з доступом до Бухгалтерії цієї компанії. Попросіть про це власника компанії.`,
  noChecklist: (company: string, month: string) =>
    `Бухгалтерка ще не підготувала список документів за ${monthNameUa(month)} для компанії ${company}, тож немає чого підтверджувати. Надсилайте документи далі, а комплект підтвердите, коли список з’явиться.`,
  alreadyConfirmed: (company: string, month: string) =>
    `Комплект документів за ${monthNameUa(month)} для компанії ${company} уже підтверджено. Бухгалтерка про це знає.`,
  missing: (company: string, month: string, open: string[]) =>
    `У списку документів за ${monthNameUa(month)} (${company}) ще бракує: ${list(open)}. Додайте їх або напишіть бухгалтерці, що вони не стосуються цього місяця, – тоді я підтверджу комплект.`,
  confirmed: (company: string, month: string) =>
    `Дякую. Я підтвердила комплект документів за ${monthNameUa(month)} для компанії ${company}. Бухгалтерка отримала сповіщення і може починати облік.`,
  failed:
    'Не вдалося зберегти підтвердження. Спробуйте за хвилину або підтвердіть комплект документів у Панелі клієнта.',
  allPresent: (company: string, month: string) =>
    `За ${monthNameUa(month)} (${company}) у вас уже є всі документи зі списку бухгалтерки. Комплект підтвердите в Панелі клієнта.`,
  confirmedBefore: (company: string, month: string) =>
    `За ${monthNameUa(month)} (${company}) комплект документів уже підтверджено.`,
  missingList: (company: string, month: string, open: string[]) =>
    `За ${monthNameUa(month)} (${company}) ще бракує: ${list(open)}.`,
}
