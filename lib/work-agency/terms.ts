import type { AgencyData, Order } from './core'

/** Warunki uzgodnione z firmą osobno w każdym projekcie agencji (budowa, kopalnia, stocznia). */

export const PROVIDERS = { agency: 'Agencja', client: 'Firma', worker: 'Pracownik' } as const
export type Provider = keyof typeof PROVIDERS
export const isProvider = (v: unknown): v is Provider => typeof v === 'string' && Object.hasOwn(PROVIDERS, v)

/** Warunki uzgodnione z firmą w jednym projekcie. */
export interface ProjectTerms {
  payment_days: number | null
  notice: string | null
  hours: string | null
  /** Kto zapewnia i płaci */
  lodging: Provider | null
  transport: Provider | null
  clothing: Provider | null
  requirements: string | null
  notes: string | null
}
export const PROVIDED = { lodging: 'Nocleg', transport: 'Dojazd', clothing: 'Odzież i sprzęt BHP' } as const
export const TERM_TEXTS = {
  hours: 'Godziny pracy i nadgodziny',
  notice: 'Wypowiedzenie i kary umowne',
  requirements: 'Wymagane uprawnienia, badania i szkolenia',
  notes: 'Inne ustalenia',
} as const

/** Co się zmieni przy przejściu osoby do innego projektu: umowy i warunki są osobne. */
export function projectChange(d: AgencyData, from: Order, to: Order): string | null {
  if (!to.project_id || from.project_id === to.project_id) return null
  const find = (id: string | null) => d.projects.find(p => p.id === id)
  const a = find(from.project_id)
  const b = find(to.project_id)
  if (!b) return null
  const diff = (Object.keys(PROVIDED) as (keyof typeof PROVIDED)[]).flatMap(k => {
    const next = b.terms?.[k]
    return next && next !== a?.terms?.[k]
      ? [`${PROVIDED[k].toLowerCase()} zapewnia ${PROVIDERS[next].toLowerCase()}`]
      : []
  })
  const needs = b.terms?.requirements
  return [
    `inny projekt (${b.name}), więc obowiązują jego warunki${diff.length ? `: ${diff.join(', ')}` : ''}`,
    ...(needs ? [`wymagane w projekcie: ${needs}`] : []),
  ].join('; ')
}
