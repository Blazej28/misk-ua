import { DEFAULT_VAT, HOME_CURRENCY } from '@/lib/invoicing/home-currency'
/**
 * Opłata biur za program MiSK (11% od ich faktur dla klientów) – napisy i waluta wersji krajowej (PL). W SK/UA ten plik jest przetłumaczony.
 * Panel superadmina zostaje po polsku.
 */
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
