/**
 * Teksty indywidualnego terminu płatności kontrahenta – wersja PL.
 * Logika (identyczna w PL/SK/UA) jest w payment-terms.ts.
 */
import type { PaymentRule } from './payment-terms'

const dmy = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
const day = (d: number | undefined) => (d && d >= 31 ? 'останній день' : `${d}-й день`)
const months = (n: number | undefined) =>
  !n ? 'того ж місяця' : n === 1 ? 'наступного місяця' : `${n}-го місяця після виставлення`

export const PT_T = {
  sectionTitle: 'Додаткові параметри',
  title: 'Термін оплати за договором',
  hint: 'Якщо договір з цим контрагентом має нетиповий термін оплати (напр. корпорація платить 3-го числа другого місяця), налаштуйте його тут. MiSK сам підставить його в кожен новий рахунок для цього контрагента. Без налаштування діє звичайний термін «X днів» із налаштувань рахунків.',
  show: 'Показати додаткові параметри',
  hide: 'Сховати додаткові параметри',
  kindLabel: 'Як рахувати термін',
  kindDefault: 'Звичайний (як у налаштуваннях рахунків)',
  kindDays: 'Інша кількість днів від виставлення',
  kindCutoff: 'Фіксований день місяця залежно від дня виставлення',
  days: 'Кількість днів від дати виставлення',
  cutoffDay: 'Рахунок виставлено до дня (включно)',
  payDay: 'Оплата в день місяця',
  payDayHint: '31 = останній день місяця',
  monthsBefore: 'Через скільки місяців – виставлено до цього дня',
  monthsAfter: 'Через скільки місяців – виставлено після цього дня',
  monthsHint: '0 = той самий місяць, 1 = наступний, 2 = другий місяць після виставлення…',
  weekend: 'Якщо термін припадає на суботу чи неділю – перенести на понеділок',
  note: 'Примітка (напр. номер договору, пункт)',
  example: 'Приклад',
  issued: 'виставлено',
  due: 'термін',
  save: 'Зберегти термін',
  remove: 'Повернути звичайний термін',
  saved: 'Термін оплати контрагента збережено',
  removed: 'Повернуто звичайний термін оплати',
  invalid: 'Заповніть усі поля терміну',
  noRole: 'Термін оплати контрагента може змінити особа з доступом до рахунків',
  noAccess: 'Немає доступу до компанії',
  presets: 'Типові умови з договорів (натисніть, потім можна змінити)',
  longest: (n: number) => `Найдовше: ${n} днів від виставлення (рахунок з початку місяця).`,
  over60: null as ((n: number) => string) | null,
  editorOver60: null as ((n: number) => string) | null,
  /** Krótki opis reguły (karta kontrahenta, edytor faktury, MiSKa) */
  describe(r: PaymentRule): string {
    const wk = r.weekend_to_monday ? ' (сб/нд → понеділок)' : ''
    if (r.kind === 'days') return `${r.days} днів від виставлення${wk}`
    return `виставлено до ${r.cutoff_day}-го → ${day(r.pay_day)} ${months(r.months_before)}; після ${r.cutoff_day}-го → ${day(r.pay_day)} ${months(r.months_after)}${wk}`
  },
  /** Podpowiedź pod polem „Termin płatności” w edytorze faktury */
  editorHint: (desc: string) => `Термін за договором з контрагентом: ${desc}`,
  /** Ostrzeżenie w szkicu faktury (WhatsApp / MiSKa) */
  draftNote: (desc: string, due: string) => `Термін оплати за договором з контрагентом (${desc}): ${dmy(due)}.`,
  date: dmy,
}
