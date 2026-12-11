/**
 * Форма «Новий проєкт» / «Редагувати» – wersja UA, od razu po ukraińsku.
 * Bez pól budowlanych na wierzchu: номер договору, місце виконання i гарантійне утримання są pod «Більше деталей».
 */
/** Pole formularza projektu, które może być schowane pod „Więcej szczegółów” (wartości zostają i zapisują się). */
export type ProjectFormField = 'buyer' | 'contract' | 'site' | 'retention'

export interface ProjectKindForm {
  namePh: string
  buyer: string
  buyerNip: string
  contract: string
  site: string
  sitePh: string
  start: string
  end: string
  /** Pola pokazane od razu; reszta jest pod „Więcej szczegółów”. */
  main: ProjectFormField[]
}

export const PROJECT_FORM: ProjectKindForm = {
  namePh: 'напр. Ремонт офісу, Замовлення Коваленко',
  buyer: 'Замовник (клієнт)',
  buyerNip: 'ЄДРПОУ / РНОКПП замовника',
  contract: 'Номер договору або замовлення',
  site: 'Місце виконання',
  sitePh: 'вулиця, номер, населений пункт (якщо є)',
  start: 'Дата початку',
  end: 'Дата завершення',
  main: ['buyer'],
}

export const PROJECT_FORM_T = {
  dialogTitle: 'Новий проєкт',
  dialogDesc: 'Після збереження ви прив’яжете до нього рахунки та витрати.',
  create: 'Створити проєкт',
  save: 'Зберегти',
  cancel: 'Скасувати',
  name: 'Назва',
  offBooks: 'Приватний проєкт – поза обліком',
  offBooksHint:
    'Напр. ремонт власного будинку. Витрати вносите вручну, без рахунків; нічого не потрапляє до обліку, ПДВ чи витрат фірми.',
  retention: 'Гарантійне утримання (% з ПДВ)',
  retentionPh: 'напр. 5',
  remindAfter: 'Нагадати про повернення утримання через',
  years: 'років',
  monthsAfterEnd: 'місяців після завершення',
  dueAt: (d: string) => `Термін повернення утримання: ${d}. Нагадування прийде за 30 днів.`,
  dueHint: 'Вкажіть дату завершення та період, і застосунок розрахує термін повернення утримання.',
  status: 'Статус',
  active: 'триває',
  finished: 'завершений',
  finishedRetention: 'завершений, утримання до отримання',
  settled: 'завершений, розрахований',
  more: 'Більше деталей',
  less: 'Менше деталей',
  filled: (n: number) => `заповнено: ${n}`,
  notes: 'Примітки',
}
