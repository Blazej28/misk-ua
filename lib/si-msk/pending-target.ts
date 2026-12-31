/**
 * Zapis MiSKi związany z konkretnym rekordem (audyt 360, SEC-11). Narzędzie, które szuka rekordu po nazwie albo
 * numerze z listy, robi to PRZED pytaniem: `prepare` znajduje rekord i układa pytanie z jego danymi, a po „Zapisz”
 * albo TAK `runTarget` zmienia dokładnie ten rekord. Bez tego nowy dokument dodany między pytaniem a odpowiedzią
 * mógłby zmienić cel zapisu. Plik czysty (bez bazy).
 */
export type WriteTarget = Record<string, unknown>
export type Prepared =
  | { question: string; target: WriteTarget }
  /** Nie ma czego potwierdzać (nie znaleziono, kilka pasuje, już zrobione) – wynik idzie od razu do modelu */
  | { result: unknown }
  /** To wywołanie nie szuka rekordu (np. nowe przypomnienie): zwykłe pytanie i zwykłe wykonanie */
  | null

export interface TargetedWrite<A> {
  prepare: (args: A) => Promise<Prepared>
  runTarget: (args: A, target: WriteTarget) => Promise<unknown>
}

/** Klucz w miska_pending_writes.args, pod którym leży ustalony rekord (schemat narzędzia go nie zna i pomija). */
export const TARGET_KEY = '_cel'

export function withTarget<T extends object, A>(tool: T, w: TargetedWrite<A>): T & TargetedWrite<A> {
  return Object.assign(tool, w)
}

export function targetedWrite(tool: unknown): TargetedWrite<Record<string, unknown>> | null {
  const t = tool as Partial<TargetedWrite<Record<string, unknown>>> | null
  return t && typeof t.prepare === 'function' && typeof t.runTarget === 'function'
    ? (t as TargetedWrite<Record<string, unknown>>)
    : null
}

/** Ustalenie rekordu i zapis w jednym kroku (wywołanie bez wcześniejszego pytania). */
export async function prepareAndRun<A>(w: TargetedWrite<A>, args: A): Promise<unknown> {
  const p = await w.prepare(args)
  if (!p) throw new Error('brak rekordu do zapisu')
  return 'result' in p ? p.result : w.runTarget(args, p.target)
}
