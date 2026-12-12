/**
 * Komunikaty błędów bazy pokazywane użytkownikowi.
 *
 * Surowy komunikat PostgreSQL/PostgREST zdradza nazwy tabel, kolumn i ograniczeń
 * („duplicate key value violates unique constraint "x_pkey"”). Taki tekst zapisujemy w logach
 * serwera, a w odpowiedzi API oddajemy zwykłe zdanie. Komunikaty programu (nasze własne
 * teksty, RAISE EXCEPTION z funkcji bazy, błędy integracji) przechodzą bez zmian.
 */

type Rule = { test: RegExp; text: string }

const RULES: Rule[] = [
  { test: /duplicate key value violates unique constraint/i, text: '__DUP__' },
  { test: /violates foreign key constraint/i, text: '__FK__' },
  { test: /violates not-null constraint|null value in column/i, text: '__NULL__' },
  { test: /violates check constraint|violates exclusion constraint/i, text: '__CHECK__' },
  { test: /invalid input syntax for type|invalid input value for enum|date\/time field value out of range|numeric field overflow/i, text: '__FORMAT__' },
  { test: /value too long for type/i, text: '__LONG__' },
  { test: /(column|relation|function) .* does not exist|Could not find the .* in the schema cache|schema cache/i, text: '__SCHEMA__' },
  { test: /permission denied for|violates row-level security/i, text: '__DENIED__' },
  { test: /JSON object requested, multiple \(or no\) rows returned|contains 0 rows/i, text: '__NOTFOUND__' },
  { test: /canceling statement due to statement timeout|deadlock detected|could not serialize access/i, text: '__BUSY__' },
]

const TEXTS: Record<string, string> = {
  __DUP__: 'Такий запис уже існує.',
  __FK__: 'Цей запис пов’язаний з іншими даними або вказує на запис, якого вже немає.',
  __NULL__: 'Не заповнено обов’язкове поле.',
  __CHECK__: 'Неправильне значення поля.',
  __FORMAT__: 'Неправильний формат даних.',
  __LONG__: 'Введений текст задовгий.',
  __SCHEMA__: 'Ця функція чекає на оновлення бази даних. Спробуйте за хвилину.',
  __DENIED__: 'Немає доступу.',
  __NOTFOUND__: 'Запис не знайдено.',
  __BUSY__: 'База даних зараз зайнята. Спробуйте ще раз.',
}

/** Tekst błędu bezpieczny do pokazania: wewnętrzny komunikat bazy → zwykłe zdanie (oryginał w logu serwera). */
export function safeErrorText(message: unknown): string {
  const raw = typeof message === 'string' ? message : message instanceof Error ? message.message : String(message ?? '')
  const rule = RULES.find(r => r.test.test(raw))
  if (!rule) return raw
  console.error('[db-error]', raw)
  return TEXTS[rule.text]
}
