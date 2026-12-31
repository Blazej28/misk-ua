import { APP_LOCALE } from '@/lib/country'

/** Teksty: zwroty, straty i terminy ważności w Magazynie (PL). W SK/UA ten plik ma teksty w języku kraju. */
export const WL_T = {
  locale: 'uk-UA',
  currency: 'грн',
  kindLabel: 'Вид',
  kinds: {
    issue: 'Видача на об’єкт / замовлення',
    return_supplier: 'Повернення постачальнику',
    damaged: 'Пошкоджений товар',
    expired: 'Прострочений товар',
    other: 'Інша втрата (загублений, крадіжка…)',
  } as Record<string, string>,
  /** Krótko w historii ruchów */
  short: {
    return_supplier: 'повернення постачальнику',
    damaged: 'пошкоджений',
    expired: 'прострочений',
    other: 'втрата',
  } as Record<string, string>,
  targetLabel: { return_supplier: 'Постачальник / номер рекламації', loss: 'Причина (необов’язково)' },
  targetPh: { return_supplier: 'напр. Епіцентр, RMA 1234', loss: 'напр. затоплений склад, термін минув 10.12' },
  saveLoss: 'Зберегти',
  savedLoss: 'Збережено – товар списано із залишку',
  hintLoss:
    'Товар списується із залишку, як при видачі. Бухгалтерка бачить це в «Повернення і втрати». При поверненні попросіть у постачальника розрахунок коригування; при втраті складіть акт (напр. списання).',
  expiry: 'Термін придатності',
  expirySaved: 'Термін придатності збережено',
  panelExpiring: 'Закінчується термін придатності (30 днів)',
  panelExpiringEmpty: 'Немає товару, у якого закінчується термін. Термін указується в картці товару при поставці.',
  expiredAgo: (d: number) => `прострочено ${-d} дн.`,
  expiresIn: (d: number) => (d === 0 ? 'закінчується сьогодні' : `залишилось ${d} дн.`),
  writeOff: 'Списати як прострочений',
  writeOffConfirm: (name: string, qty: string) => `Списати із залишку як прострочений: ${name}, ${qty}?`,
  panelLosses: 'Повернення і втрати',
  panelLossesEmpty: 'Цього місяця не було повернень і втрат.',
  total: 'Разом (за останньою ціною закупівлі)',
  month: 'Місяць',
}
