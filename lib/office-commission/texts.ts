/**
 * Prowizja MiSK od faktur biur – napisy i waluta wersji krajowej (UA, po ukraińsku). Panel superadmina po polsku.
 */
import { DEFAULT_VAT, HOME_CURRENCY } from '@/lib/invoicing/home-currency'

export const OC_HOME_CURRENCY = HOME_CURRENCY
export const OC_DEFAULT_VAT = DEFAULT_VAT
export const OC_UNIT = 'посл.'

export const OC_TEXTS = {
  line: (pct: number, number: string, client: string) =>
    `Комісія MiSK ${String(pct).replace('.', ',')}% з рахунку ${number}${client ? ` для ${client}` : ''}`,
  correctionLine: (commissionNumber: string) => `Комісія MiSK (рахунок ${commissionNumber})`,
  correctionReason: (number: string) => `Зміна суми рахунку бюро ${number} (коригування або анулювання)`,
  notes: 'Комісія за обслуговування клієнта бюро в застосунку MiSK (модель перепродажу).',
}
