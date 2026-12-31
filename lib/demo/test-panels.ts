import type { DemoKind } from '@/lib/demo/kinds'

/** Testowe panele superadmina: zwykłe demo (fikcyjne dane, blokada wysyłek), tylko pod stałym przyciskiem. */
export type TestPanel = 'ksiegowa' | 'firma'

export const TEST_PANELS: Record<TestPanel, { label: string; hint: string; kind: DemoKind }> = {
  ksiegowa: { label: 'Testowa księgowa', hint: 'Panel księgowej z 3 fikcyjnymi firmami-klientami', kind: 'biuro' },
  firma: { label: 'Testowa firma', hint: 'Panel klienta fikcyjnej firmy', kind: 'tov' },
}
