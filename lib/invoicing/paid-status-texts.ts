import { APP_LOCALE } from '@/lib/country'

/**
 * Teksty statusu płatności na listach faktur (znaczek, menu zmiany statusu, powiadomienie z „Cofnij”).
 * Plik krajowy: w wersjach SK/UA ten sam klucz, teksty w języku wersji.
 */
export const PAID_TEXTS = {
  paid: 'оплачено',
  paidPurchase: 'оплачено',
  partial: 'частково',
  unpaid: 'до сплати',
  menuTitle: 'Статус оплати',
  changeHint: 'Натисніть, щоб змінити статус оплати',
  markPaid: 'Оплачено',
  markUnpaid: 'До сплати',
  partialMenu: 'Оплачено частково…',
  removesPartial: 'видалить додані вручну оплати',
  current: 'зараз',
  markedPaid: (n: string) => `${n}: позначено як оплачений`,
  markedUnpaid: (n: string) => `${n}: позначено як до сплати`,
  invoice: 'Рахунок',
  // Kompensata / potrącenie
  locale: 'uk-UA',
  currency: 'UAH',
  offsetPill: 'взаємозалік',
  offsetMenu: 'Оплачено взаємозаліком…',
  offsetPart: (amount: string) => `у т.ч. взаємозалік ${amount}`,
  offsetTitle: 'Оплачено взаємозаліком',
  offsetIntro: (nr: string, left: string) =>
    `Рахунок ${nr}: залишилося розрахуватися ${left}. Вкажіть суму, погашену взаємозаліком (зарахуванням зустрічних вимог) – рахунок більше не буде «до сплати», а в розрахунках буде видно, що це не переказ і не готівка.`,
  offsetAmount: 'Сума взаємозаліку',
  offsetDate: 'Дата взаємозаліку',
  offsetDoc: 'Зустрічний рахунок або акт взаємозаліку (необов’язково)',
  offsetDocPlaceholder: 'напр. СФ-12/2026 або акт № 1',
  offsetAll: 'Уся сума – рахунок буде розраховано.',
  offsetLeft: (left: string) => `Залишиться до сплати: ${left}`,
  offsetSave: 'Зберегти взаємозалік',
  saving: 'Зберігаю…',
  cancel: 'Скасувати',
  offsetBadAmount: 'Вкажіть суму більше нуля',
  offsetTooMuch: 'Сума більша, ніж залишилося розрахуватися',
  offsetBadDate: 'Вкажіть дату',
  offsetNote: 'Взаємозалік',
  offsetDocShort: (doc: string) => `до ${doc}`,
  markedOffset: (n: string) => `${n}: оплачено взаємозаліком`,
  markedOffsetPart: (n: string) => `${n}: взаємозалік збережено (частково)`,
}
