'use client'

import type { DataTable, Plan, RunResult } from './types'

/**
 * Pamięć Analizy plików w TEJ przeglądarce (IndexedDB): wgrane tabele, polecenie i wynik przetrwają
 * przejście na inny ekran i powrót przez dobę od ostatniej zmiany. Nic nie idzie na serwer.
 * Osobno dla każdej osoby i firmy; czyszczone przyciskiem „Wyczyść”, po dobie i przy wylogowaniu.
 */

export const ANALYSIS_KEEP_MS = 24 * 60 * 60 * 1000

export interface SavedAnalysis {
  tables: DataTable[]
  instruction: string
  refine: string
  attempt: { instruction: string; plan: Plan } | null
  result: RunResult | null
  sheet: number
}

interface Row extends SavedAnalysis {
  key: string
  savedAt: number
}

const DB = 'misk-file-analysis'
const STORE = 'state'

export const savedKey = (userId: string, companyId: string) => `${userId}:${companyId}`

/** Czy zapis jeszcze ważny (dobę od ostatniej zmiany). */
export const isFresh = (savedAt: number, now = Date.now()) => now - savedAt < ANALYSIS_KEEP_MS

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no indexedDB'))
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'key' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('indexedDB'))
  })
}

async function tx<T>(
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  const db = await open()
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const t = db.transaction(STORE, mode)
      const r = run(t.objectStore(STORE))
      t.oncomplete = () => resolve(r ? r.result : undefined)
      t.onerror = () => reject(t.error ?? new Error('indexedDB'))
      t.onabort = () => reject(t.error ?? new Error('indexedDB'))
    })
  } finally {
    db.close()
  }
}

/** Zapis z czasem; zwraca chwilę, do której będzie pamiętany (albo null, gdy przeglądarka nie pozwala). */
export async function saveAnalysis(key: string, state: SavedAnalysis): Promise<number | null> {
  const savedAt = Date.now()
  try {
    await tx('readwrite', s => s.put({ ...state, key, savedAt } satisfies Row))
    return savedAt + ANALYSIS_KEEP_MS
  } catch {
    return null // tryb prywatny, brak miejsca – działa jak dotąd, bez pamięci
  }
}

export async function loadAnalysis(key: string): Promise<(SavedAnalysis & { until: number }) | null> {
  try {
    const all = (await tx<Row[]>('readonly', s => s.getAll())) ?? []
    // przy okazji usuń stare zapisy (wszystkich firm tej przeglądarki)
    const old = all.filter(r => !isFresh(r.savedAt)).map(r => r.key)
    if (old.length) await tx('readwrite', s => void old.forEach(k => s.delete(k)))
    const row = all.find(r => r.key === key && isFresh(r.savedAt))
    if (!row) return null
    const { key: _k, savedAt, ...state } = row
    return { ...state, until: savedAt + ANALYSIS_KEEP_MS }
  } catch {
    return null
  }
}

export async function clearAnalysis(key: string): Promise<void> {
  try {
    await tx('readwrite', s => s.delete(key))
  } catch {
    /* nic do wyczyszczenia */
  }
}

/** Wylogowanie: usuń pliki wszystkich firm z tej przeglądarki (wspólny komputer). */
export function clearAllAnalyses(): void {
  try {
    if (typeof indexedDB !== 'undefined') indexedDB.deleteDatabase(DB)
  } catch {
    /* brak IndexedDB */
  }
}
