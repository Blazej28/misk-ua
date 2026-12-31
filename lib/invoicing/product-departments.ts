/**
 * Działy cennika usług: poziom nad kategorią (Dział → Kategoria → Pozycja), np. „Sucha zabudowa”, „Glazura”.
 * Lista działów należy do firmy; dodaje je tylko właściciel lub administrator firmy, żeby nie było ich tysiąca.
 * Pozycja bez działu (department_id = NULL) należy do działu zapasowego „Inne”.
 * AI dobiera dział nowym pozycjom, ale wyłącznie z istniejących działów (nigdy nie tworzy nowych).
 */

export interface ProductDepartment {
  id: string
  name: string
  sort: number
  is_fallback: boolean
}

/** Wartość filtra „wszystkie działy”. */
export const ALL_DEPARTMENTS = '__all__'

export function sortDepartments<T extends { name: string; sort: number; is_fallback?: boolean }>(list: T[]): T[] {
  return [...list].sort(
    (a, b) =>
      Number(!!a.is_fallback) - Number(!!b.is_fallback) || a.sort - b.sort || a.name.localeCompare(b.name, 'pl'),
  )
}

/** Dział pozycji do filtrowania: brak działu albo dział usunięty = dział zapasowy „Inne” (jeśli firma go ma). */
export function departmentOf(
  product: { department_id?: string | null },
  departments: ProductDepartment[],
): string | null {
  const id = product.department_id
  if (id && departments.some(d => d.id === id)) return id
  return departments.find(d => d.is_fallback)?.id ?? null
}

/** Pozycje widoczne w wybranym dziale (ALL_DEPARTMENTS = wszystkie). */
export function inDepartment<T extends { department_id?: string | null }>(
  products: T[],
  departments: ProductDepartment[],
  selected: string,
): T[] {
  if (selected === ALL_DEPARTMENTS || !departments.some(d => d.id === selected)) return products
  return products.filter(p => departmentOf(p, departments) === selected)
}

/** Liczba pozycji w każdym dziale (po id działu). */
export function departmentCounts(
  products: { department_id?: string | null }[],
  departments: ProductDepartment[],
): Map<string, number> {
  const out = new Map<string, number>()
  for (const p of products) {
    const d = departmentOf(p, departments)
    if (d) out.set(d, (out.get(d) ?? 0) + 1)
  }
  return out
}

/** Nazwa działu: przycinamy, scalamy spacje, max 60 znaków. Pusta = błąd. */
export function cleanDepartmentName(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.replace(/\s+/g, ' ').trim().slice(0, 60)
  return s || null
}

export interface ClassifyItem {
  /** numer w zapytaniu (1…n) */
  i: number
  name: string
  category: string | null
  description: string | null
}

export function buildDepartmentPrompt(
  departments: { name: string }[],
  items: ClassifyItem[],
  companyName: string,
): string {
  const list = items
    .map(
      p =>
        `${p.i}. ${p.name.slice(0, 300)}${p.category ? ` | kategoria: ${p.category}` : ''}${p.description ? ` | opis: ${p.description.slice(0, 200)}` : ''}`,
    )
    .join('\n')
  return `Jesteś kosztorysantem w firmie wykonawczej „${companyName}”.
Przypisz każdą pozycję cennika usług do jednego działu z listy. Używaj wyłącznie nazw z listy, dokładnie tak, jak są zapisane.
Kieruj się tym, jaka to praca (nazwa, kategoria, opis). Jeśli żaden dział nie pasuje albo nie jesteś pewien, wpisz null.

Działy:
${departments.map(d => `- ${d.name}`).join('\n')}

Pozycje:
${list}

Odpowiedz samym JSON-em, bez komentarza: [{"i": 1, "department": "nazwa z listy albo null"}, ...]`
}

/** Odpowiedź AI → numer pozycji → nazwa działu z listy (inne nazwy odrzucamy). */
export function parseDepartmentAnswer(text: string, departments: { name: string }[]): Map<number, string> {
  const out = new Map<number, string>()
  const m = text.match(/\[[\s\S]*\]/)
  if (!m) return out
  let arr: unknown
  try {
    arr = JSON.parse(m[0])
  } catch {
    return out
  }
  if (!Array.isArray(arr)) return out
  const byLower = new Map(departments.map(d => [d.name.trim().toLowerCase(), d.name]))
  for (const r of arr as { i?: unknown; department?: unknown }[]) {
    const i = Number(r?.i)
    if (!Number.isInteger(i) || typeof r?.department !== 'string') continue
    const name = byLower.get(r.department.trim().toLowerCase())
    if (name) out.set(i, name)
  }
  return out
}
