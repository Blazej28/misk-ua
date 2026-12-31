/**
 * Teksty kontroli „ta sama osoba w Kadrach i na fakturach” (PL). Jedyny plik różny między wersjami krajowymi
 * (SK: DIČ / rodné číslo / dohody, UA: РНОКПП / ФОП).
 */
import { APP_LOCALE } from '@/lib/country'
import type { MatchKind, PersonKind, Strength } from './core'

const money = (v: number) => v.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' грн'
const plDate = (iso: string | null | undefined) =>
  iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : ''
const uaDate = (iso: string | null | undefined) =>
  iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : ''

export const PO = {
  locale: 'uk-UA',
  money,
  date: uaDate,
  pageTitle: 'Ті самі особи: кадри і рахунки',
  pageLink: '/hr/te-same-osoby',
  pageIntro:
    'MiSKa порівнює людей із кадрів (табелі та акти до ЦПД, Працівники) з постачальниками вхідних рахунків (фото, e-mail, Закупівлі) за РНОКПП/ЄДРПОУ, номером рахунку та ім’ям і прізвищем. Це захищає від подвійної оплати тієї самої роботи: за договором і за рахунком ФОП.',
  kinds: { nip: 'код ЄДРПОУ/РНОКПП', pesel: 'РНОКПП', account: 'номер рахунку', name: 'ім’я та прізвище' } as Record<
    MatchKind,
    string
  >,
  strength: { sure: 'точно', likely: 'ймовірно' } as Record<Strength, string>,
  personKind: { attendance: 'Табелі та акти', employee: 'Працівники' } as Record<PersonKind, string>,
  contract: (t: string | null | undefined) =>
    (
      ({
        civil_law: 'цивільно-правовий договір (ЦПД)',
        task_order: 'договір підряду',
        employment_contract: 'трудовий договір',
        b2b: 'ФОП (рахунки)',
        other: 'інший договір',
      }) as Record<string, string>
    )[t ?? ''] ?? 'у кадрах',
  matchedBy: (kinds: MatchKind[]) => `збіг: ${kinds.map(k => PO.kinds[k]).join(', ')}`,
  invoiceBadge: 'особа з кадрів',
  invoiceBadgeTitle: (person: string) =>
    `${person} є також у кадрах (договір / виплати). Перевірте, чи цей рахунок не за ту саму роботу.`,
  payWarnShort: 'перевірте перед оплатою: особа з кадрів',
  bannerTitle: (person: string, contract: string) => `Увага: ${person} є також у кадрах (${contract})`,
  bannerBody:
    'Ця особа отримує виплати через кадри і водночас виставляє компанії рахунки як ФОП. Переконайтеся, що рахунок за іншу послугу, ніж договір, – інакше компанія заплатить двічі за ту саму роботу.',
  bannerPay: 'Перед оплатою уточніть у кадровика, чи це не та сама робота, що й за договором.',
  workerTitle: (n: number, total: number) => `Ця особа виставляє компанії рахунки: ${n} на ${money(total)}`,
  workerBody: 'Перевірте, чи рахунки не за ту саму роботу, що й договір (подвійна виплата).',
  okButton: 'Усе гаразд – інша послуга',
  okNotePlaceholder: 'Коротко: за що рахунки (напр. прибирання офісу поза договором)',
  okSave: 'Зберегти – більше не попереджати',
  okDone: 'Збережено: щодо цієї пари більше не попереджатимемо',
  okBy: (name: string, at: string, note: string | null) =>
    `Перевірено: ${name}, ${uaDate(at)}${note ? ` – ${note}` : ''}`,
  reopen: 'Відновити попередження',
  showSummary: 'Зведення виплат',
  showInvoices: 'Показати рахунки',
  openPerson: 'Відкрити в кадрах',
  scanNow: 'Перевірити зараз',
  scanning: 'Перевіряю всі рахунки та кадри…',
  scanDone: (n: number) =>
    n ? `Знайдено для перевірки: ${n}` : 'Нічого нового – тих самих осіб у кадрах і рахунках немає',
  emptyOpen: 'Немає осіб для перевірки. MiSKa перевіряє щоранку і щоразу, коли ви відкриваєте Закупівлі.',
  sectionInvoices: 'Особи з кадрів, які виставляють компанії рахунки',
  sectionDuplicates: 'Та сама особа двічі в кадрах',
  duplicateTitle: (a: string, b: string) => `${a} і ${b}`,
  duplicateBody:
    'Дві картки тієї самої особи. За двох договорів (або договору і ФОП) легко виплатити двічі – перевірте, чи потрібні обидві.',
  duplicateOk: 'Це різні особи / потрібні обидві картки',
  showChecked: (n: number) => `Перевірені (${n})`,
  summaryTitle: (person: string) => `Виплати для: ${person}`,
  summaryHr: 'З кадрів (акти / відомості, нараховано)',
  summaryInvoices: 'З рахунків',
  summaryPaidInvoices: 'з них оплачені рахунки',
  summaryBank: 'Перекази на рахунок цієї особи (виписка)',
  summaryMonth: 'Місяць',
  summaryBoth: 'у цьому місяці виплати з обох джерел',
  summaryHrNote: 'Акти з табелів пораховано як години × ставка (або сума договору підряду).',
  summaryInvoiceList: 'Рахунки від цієї особи',
  summaryTotal: 'Разом',
  noAccess: 'Зведення виплат бачить особа з доступом до кадрів.',
  fieldNip: 'ЄДРПОУ / РНОКПП ФОП (якщо є)',
  fieldBank: 'Рахунок IBAN для виплат',
  fieldHint: 'За кодом і IBAN MiSKa виявить рахунки від цієї особи (подвійна оплата).',
  notifyTitle: (n: number) =>
    n === 1 ? 'Та сама особа в кадрах і в рахунках' : `Ті самі особи в кадрах і в рахунках: ${n}`,
  notifyBody: (lines: string[]) =>
    `${lines.join('\n')}\n\nПеревірте, чи компанія не платить двічі за ту саму роботу (договір і рахунок). Якщо це інша послуга, позначте «Усе гаразд – інша послуга».`,
  notifyLine: (person: string, contract: string, seller: string, n: number, total: number) =>
    `• ${person} (${contract}) – ${n} ${n === 1 ? 'рахунок' : n < 5 ? 'рахунки' : 'рахунків'} від «${seller}» на ${money(total)}`,
  notifyDupLine: (a: string, b: string) => `• ${a} – дві картки в кадрах (${b})`,
  notifyButton: 'Перевірити осіб',
}
