import { APP_LOCALE } from '@/lib/country'

/**
 * Prywatny zakup na fakturze firmy (np. kartą służbową): nie idzie w koszty, osoba oddaje pieniądze firmie.
 * Plik krajowy: w wersjach SK/UA ten sam klucz, teksty w języku wersji.
 */
export const PRIVATE_TEXTS = {
  locale: 'uk-UA',
  currency: 'грн',
  menuMark: 'Приватна покупка – повернути фірмі',
  menuMarkHint: 'не йде у витрати, особа повертає гроші',
  menuUnmark: 'Це не приватна покупка',
  menuSettled: 'Особа повернула гроші – розраховано',
  menuOwed: 'Скасувати розрахунок – знову до повернення',
  owed: 'Приватна покупка – повернути фірмі',
  settled: (date: string) => `Приватна покупка – розраховано ${date}`,
  settledShort: 'Розраховано',
  undoSettled: 'Відмінити',
  whoPlaceholder: 'Чия це покупка? – виберіть',
  noteTitle:
    'Приватна покупка, оплачена грошима фірми (напр. корпоративною карткою). Не йде у витрати, облік і ПДВ; особа повертає фірмі суму з ПДВ.',
  markedToast: (n: string) => `${n}: приватна покупка – повернути фірмі. Виберіть, чия це покупка.`,
  unmarkedToast: (n: string) => `${n}: уже не приватна покупка – проведіть її як звичайну витрату`,
  settledToast: (n: string) => `${n}: розраховано – особа повернула гроші`,
  owedToast: (n: string) => `${n}: знову повернути фірмі`,
  whoToast: (who: string) => `Приватна покупка: ${who}`,
  undo: 'Відмінити',
  filter: 'Приватні покупки',
  filterTitle:
    'Покупки, позначені як приватні (усі місяці): хто і скільки має повернути фірмі, а також уже розраховані.',
  summaryOwed: 'Повернути фірмі:',
  summaryNobody: 'особу не вибрано',
  summaryNone: 'Ніхто нічого не має повертати.',
  errBooking: 'Це приватна покупка – у витрати не проводиться. Спершу виберіть «Це не приватна покупка».',
  errOnlyPurchase: 'Приватну покупку можна позначити лише на рахунку покупки',
  errPerson: 'Неправильна особа',
  errNotPrivate: 'Цей рахунок не позначено як приватну покупку',
  saveError: 'Помилка збереження',
}
