'use client'

/** Kolory i znaczek kategorii faktury (wspólne dla listy zakupów, faktury i ustawień). */
export interface CategoryRow {
  id: string
  name: string
  color: string
  sort_order: number
  invoice_count?: number
  /** Zarchiwizowana: widać ją na starych fakturach, ale nie da się jej wybrać */
  archived?: boolean
  /** Sposób rozłożenia kosztu w zestawieniach (null = domyślny z nazwy) */
  cost_spread?: 'one_time' | 'monthly' | 'spread' | null
  spread_months?: number | null
}

/** Kategorie do wyboru: aktywne plus zarchiwizowana, jeśli to bieżąca wartość (żeby pole pokazało nazwę). */
export function selectableCategories<T extends CategoryRow>(list: T[], current?: string | null): T[] {
  return list.filter(c => !c.archived || c.id === current)
}

export const CATEGORY_COLOR_CLASS: Record<string, string> = {
  slate: 'bg-slate-500/15 text-slate-700 dark:text-slate-300',
  blue: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
  green: 'bg-green-500/15 text-green-700 dark:text-green-300',
  amber: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
  orange: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
  red: 'bg-red-500/15 text-red-700 dark:text-red-300',
  violet: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  pink: 'bg-pink-500/15 text-pink-700 dark:text-pink-300',
  teal: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',
  cyan: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
}

export const CATEGORY_DOT_CLASS: Record<string, string> = {
  slate: 'bg-slate-500',
  blue: 'bg-blue-500',
  green: 'bg-green-500',
  amber: 'bg-amber-500',
  orange: 'bg-orange-500',
  red: 'bg-red-500',
  violet: 'bg-violet-500',
  pink: 'bg-pink-500',
  teal: 'bg-teal-500',
  cyan: 'bg-cyan-500',
}

export function CategoryBadge({ category }: { category: Pick<CategoryRow, 'name' | 'color'> }) {
  return (
    <span
      className={`inline-flex max-w-[12rem] items-center truncate whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${
        CATEGORY_COLOR_CLASS[category.color] ?? CATEGORY_COLOR_CLASS.slate
      }`}
    >
      {category.name}
    </span>
  )
}
