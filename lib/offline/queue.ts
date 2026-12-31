'use client'

/**
 * Tryb offline: rzeczy zrobione bez internetu (nagrania, zdjęcia dokumentów, notatki i polecenia)
 * czekają w pamięci TEGO urządzenia (IndexedDB) – nigdzie nie są wysyłane, dopóki nie wróci internet.
 * Po powrocie zasięgu nagrania i zdjęcia idą raz, tą samą drogą co w trybie online; notatki zostają
 * w urządzeniu, dopóki użytkownik sam nie wyśle ich do MiSKi albo nie usunie.
 */
export type OfflineKind = 'voice' | 'photo' | 'note'

export interface OfflineItem {
  id: string
  kind: OfflineKind
  companyId: string
  companyName: string | null
  /** Kto to zapisał: wysyła się tylko z konta tej osoby (audyt SEC-22). Brak = zapis sprzed tej zmiany. */
  userId?: string | null
  createdAt: string
  /** Nagranie albo zdjęcie/PDF */
  blob?: Blob
  name?: string
  /** Notatka / polecenie (dla nagrania i zdjęcia: opcjonalny dopisek) */
  text?: string
  /** Ostatni błąd wysyłki zgłoszony przez serwer (np. za duży plik) – element nie wysyła się sam ponownie */
  error?: string
}

const DB = 'misk-offline'
const STORE = 'items'
export const OFFLINE_CHANGED = 'misk-offline-changed'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('Ta przeglądarka nie ma pamięci offline'))
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('Nie udało się otworzyć pamięci offline'))
  })
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode)
      const r = run(t.objectStore(STORE))
      t.oncomplete = () => resolve(r.result)
      t.onerror = () => reject(t.error ?? new Error('Błąd pamięci offline'))
      t.onabort = () => reject(t.error ?? new Error('Brak miejsca w pamięci urządzenia'))
    })
  } finally {
    db.close()
  }
}

function changed() {
  try {
    window.dispatchEvent(new Event(OFFLINE_CHANGED))
    new BroadcastChannel(OFFLINE_CHANGED).postMessage(1)
  } catch {
    /* starsza przeglądarka */
  }
}

/** Zmiany kolejki (także z innej karty). Zwraca funkcję wyłączającą nasłuch. */
export function onOfflineChange(cb: () => void): () => void {
  window.addEventListener(OFFLINE_CHANGED, cb)
  let bc: BroadcastChannel | null = null
  try {
    bc = new BroadcastChannel(OFFLINE_CHANGED)
    bc.onmessage = cb
  } catch {
    bc = null
  }
  return () => {
    window.removeEventListener(OFFLINE_CHANGED, cb)
    bc?.close()
  }
}

export async function addOfflineItem(item: Omit<OfflineItem, 'id' | 'createdAt'>): Promise<OfflineItem> {
  const full: OfflineItem = {
    ...item,
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
  }
  await tx('readwrite', s => s.put(full))
  // prośba, żeby przeglądarka nie czyściła tej pamięci przy braku miejsca (bez okienka w większości przeglądarek)
  navigator.storage?.persist?.().catch(() => {})
  changed()
  return full
}

export async function updateOfflineItem(item: OfflineItem) {
  await tx('readwrite', s => s.put(item))
  changed()
}

/** Rzecz tej osoby; zapisane przed 30.12.2026 nie mają właściciela, więc widzi je każdy na tym urządzeniu. */
export const ownedBy = (item: Pick<OfflineItem, 'userId'>, userId: string | null | undefined) =>
  !item.userId || item.userId === userId

export async function listOfflineItems(userId: string | null | undefined): Promise<OfflineItem[]> {
  try {
    const all = await tx<OfflineItem[]>('readonly', s => s.getAll() as IDBRequest<OfflineItem[]>)
    return all.filter(i => ownedBy(i, userId)).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  } catch {
    return []
  }
}

export async function removeOfflineItem(id: string) {
  await tx('readwrite', s => s.delete(id))
  changed()
}

/** Ostatnia firma wybrana w aplikacji – tryb offline zapisuje rzeczy do niej (tylko id i nazwa oraz id osoby, w tym urządzeniu). */
const COMPANY_KEY = 'misk:offline-company'
export function rememberOfflineCompany(id: string, name: string | null, userId: string | null) {
  try {
    localStorage.setItem(COMPANY_KEY, JSON.stringify({ id, name, userId }))
  } catch {
    /* pełna pamięć – tryb offline zapyta o zalogowanie */
  }
}
export function offlineCompany(): { id: string; name: string | null; userId?: string | null } | null {
  try {
    const v = JSON.parse(localStorage.getItem(COMPANY_KEY) || 'null')
    return v && typeof v.id === 'string' ? v : null
  } catch {
    return null
  }
}

/** Polecenie zapisane offline, które użytkownik chce teraz wysłać do MiSKi: okno MiSKi otworzy się z tym tekstem. */
export const PENDING_ASK_KEY = 'miska:pending-ask'

/** Czy błąd to brak sieci (a nie odmowa serwera). */
export function isNetworkError(e: unknown) {
  return (typeof navigator !== 'undefined' && navigator.onLine === false) || e instanceof TypeError
}
