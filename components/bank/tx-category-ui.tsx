'use client'

import {
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  Banknote,
  Briefcase,
  CreditCard,
  HandCoins,
  KeyRound,
  Landmark,
  Percent,
  ShieldAlert,
  Truck,
  Undo2,
  User,
  Users,
  type LucideIcon,
} from 'lucide-react'
import type { TxCategory } from '@/lib/bank/tx-category'

/** Wygląd kategorii operacji: nazwa, ikonka i kolor kółka w „Historii rachunku”. */
export const CATEGORY_UI: Record<TxCategory, { label: string; icon: LucideIcon; cls: string }> = {
  customer: {
    label: 'Od klientów',
    icon: HandCoins,
    cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  },
  supplier: {
    label: 'Dostawcy',
    icon: Truck,
    cls: 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
  },
  salary: {
    label: 'Wynagrodzenia',
    icon: Users,
    cls: 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
  },
  fee: {
    label: 'Honoraria i usługi',
    icon: Briefcase,
    cls: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300',
  },
  tax: {
    label: 'Podatki i składki',
    icon: Landmark,
    cls: 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
  },
  refund: {
    label: 'Zwroty',
    icon: Undo2,
    cls: 'bg-teal-100 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300',
  },
  wrong_payment: {
    label: 'Błędne płatności',
    icon: ShieldAlert,
    cls: 'bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300',
  },
  private: {
    label: 'Prywatne',
    icon: User,
    cls: 'bg-pink-100 text-pink-700 dark:bg-pink-500/15 dark:text-pink-300',
  },
  deposit: {
    label: 'Kaucje i depozyty',
    icon: KeyRound,
    cls: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-500/15 dark:text-yellow-300',
  },
  card: {
    label: 'Płatności kartą',
    icon: CreditCard,
    cls: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-300',
  },
  cash: {
    label: 'Gotówka',
    icon: Banknote,
    cls: 'bg-lime-100 text-lime-800 dark:bg-lime-500/15 dark:text-lime-300',
  },
  bank_fee: {
    label: 'Opłaty bankowe',
    icon: Percent,
    cls: 'bg-slate-200 text-slate-700 dark:bg-slate-500/20 dark:text-slate-300',
  },
  transfer: {
    label: 'Przelewy własne',
    icon: ArrowRightLeft,
    cls: 'bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300',
  },
  other_in: {
    label: 'Inne wpływy',
    icon: ArrowDownLeft,
    cls: 'bg-muted text-muted-foreground',
  },
  other_out: {
    label: 'Inne wydatki',
    icon: ArrowUpRight,
    cls: 'bg-muted text-muted-foreground',
  },
}

export function CategoryIcon({ category, className = '' }: { category: TxCategory; className?: string }) {
  const c = CATEGORY_UI[category]
  const Icon = c.icon
  return (
    <span
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${c.cls} ${className}`}
      title={c.label}
      aria-label={c.label}
    >
      <Icon className="h-4 w-4" />
    </span>
  )
}
