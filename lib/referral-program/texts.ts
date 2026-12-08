/**
 * Program polecający – napisy wersji krajowej (UA, po ukraińsku). Reszta kodu programu jest wspólna z PL.
 * Etykiety powodów blokady zostają po polsku (widzi je tylko superadmin).
 */
import type { BlockReason } from './core'

export const REF_LOCALE = 'uk-UA'
export const REF_CURRENCY = 'UAH'

export const REF_TEXTS = {
  title: 'Реферальна програма',
  subtitle: 'Рекомендуйте MiSK іншим компаніям і бухгалтерським бюро. Комісії зменшують ваш рахунок за MiSK.',
  linkTitle: 'Ваше реферальне посилання',
  linkHint: 'Компанія, яка зареєструється за цим посиланням, назавжди закріплюється за вами.',
  copy: 'Копіювати посилання',
  copied: 'Посилання скопійовано',
  rulesTitle: 'Як це працює',
  rule1: (p: number) => `${fmtPct(p)} з кожного оплаченого рахунку за MiSK компанії, яку ви порекомендували (рівень 1).`,
  rule2: (p: number) => `${fmtPct(p)} з рахунків компаній, які порекомендує ваша рекомендована компанія (рівень 2). Далі ланцюжок не йде.`,
  rule3: 'Комісію рахуємо від повної суми передплати рекомендованої компанії без ПДВ, коли рахунок оплачено.',
  rule4: 'Комісії спочатку зменшують ваш рахунок за MiSK (навіть до нуля). Надлишок залишається на балансі.',
  balanceTitle: 'Баланс комісій',
  earned: 'Нараховані комісії',
  used: 'Враховано в рахунках MiSK',
  balance: 'До врахування',
  balanceHint: 'Баланс врахуємо в найближчому рахунку за MiSK. Виплату надлишку погодимо окремо.',
  creditCompany: 'Враховувати в рахунку компанії',
  creditCompanyNone: 'У вас немає компанії, де ви власник, – комісії залишаються на балансі.',
  onlyOwnCompany: 'Можна вибрати лише компанію, власником якої ви є',
  saved: 'Збережено',
  saveError: 'Не вдалося зберегти',
  level1Title: 'Рекомендовані вами (рівень 1)',
  level1Empty: 'За вашим посиланням ще ніхто не зареєструвався.',
  level2Title: 'Рекомендовані вашими рекомендованими (рівень 2)',
  level2Hint: 'З міркувань захисту даних тут видно лише тип (компанія чи бюро) і суму комісії.',
  level2Empty: 'Немає компаній на рівні 2.',
  colName: 'Компанія',
  colKind: 'Тип',
  colSince: 'З',
  colStatus: 'Статус',
  colAmount: 'Комісія разом',
  colLastMonth: 'Останній місяць',
  colMonth: 'Місяць',
  colL1: 'Рівень 1',
  colL2: 'Рівень 2',
  colUsed: 'Враховано',
  historyTitle: 'Історія за місяцями',
  historyEmpty: 'Нарахованих комісій немає.',
  kindCompany: 'Компанія',
  kindOffice: 'Бухгалтерське бюро',
  statusActive: 'Активна',
  statusBlocked: 'Заблокована',
  codeBlocked: 'Ваше реферальне посилання заблоковано. Зв’яжіться з нами.',
  disabled: 'Реферальна програма тимчасово вимкнена.',
  loadError: 'Не вдалося завантажити реферальну програму',
  registerBannerSimple: 'Ви реєструєтеся за рекомендацією – компанію буде закріплено за особою, яка вас порекомендувала.',
  discountLine: (p: number) => `Знижка за реферальною програмою (${fmtPct(p)})`,
  creditLine: 'Комісії за реферальною програмою (зарахування)',
}

export const BLOCK_REASON_LABEL: Record<BlockReason | 'admin', string> = {
  self: 'Polecenie samego siebie',
  same_nip: 'Ten sam kod (ЄДРПОУ/РНОКПП) co firma polecającego',
  nip_already_referred: 'Ten kod był już polecony',
  code_blocked: 'Link polecającego zablokowany',
  admin: 'Zablokowane przez administratora',
}

export function fmtPct(p: number): string {
  return `${String(p).replace('.', ',')}%`
}

export function fmtMoney(n: number, currency = REF_CURRENCY): string {
  return new Intl.NumberFormat(REF_LOCALE, { style: 'currency', currency }).format(n || 0)
}
