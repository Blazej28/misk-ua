'use client'

import { useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { sleep } from '@/lib/utils'

/**
 * „Pobierz wszystko z okresu” z KSeF działa niezależnie od okna importu.
 *
 * Pętla po paczkach 3-miesięcznych żyje tutaj (poza komponentem), więc import trwa dalej, gdy
 * użytkownik zminimalizuje okno, zamknie je albo przejdzie na inną stronę programu. Mały wskaźnik
 * (KsefBulkIndicator w layoucie) pokazuje postęp i po kliknięciu otwiera z powrotem pełne okno.
 * Stan zapisuje się w localStorage: po odświeżeniu albo zamknięciu karty pobrane paczki zostają,
 * a wskaźnik proponuje „Wznów” (pobierze tylko brakujące okresy).
 */

export type ChunkState = {
  from: string
  to: string
  status: 'waiting' | 'running' | 'done' | 'error'
  created?: number
  fetched?: number
  message?: string
}

export type BulkJob = {
  companyId: string
  companyName?: string
  chunks: ChunkState[]
  busy: boolean
  waitInfo: string | null
  /** Błąd, którego ponawianie nic nie da (brak uprawnień, KSeF nieskonfigurowany) */
  blocker: string | null
  /** Firma bez połączenia z KSeF – okno importu pokaże „Połącz z KSeF” i wznowi po połączeniu */
  noConnection: boolean
  /** Użytkownik widział wynik (w oknie albo zamknął wskaźnik) */
  resultSeen: boolean
}

type State = { job: BulkJob | null; modalOpen: boolean }

const STORAGE_KEY = 'misk-ksef-bulk-import'
const OPEN_EVENT = 'misk:ksef-import-open'
export const BULK_DONE_EVENT = 'ksef-bulk-done'

let state: State = { job: null, modalOpen: false }
let cancelled = false
const listeners = new Set<() => void>()

function persist() {
  if (typeof window === 'undefined') return
  try {
    const j = state.job
    if (!j) localStorage.removeItem(STORAGE_KEY)
    else
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          companyId: j.companyId,
          companyName: j.companyName,
          chunks: j.chunks,
          blocker: j.blocker,
          resultSeen: j.resultSeen,
        }),
      )
  } catch {
    /* brak miejsca / tryb prywatny – stan tylko w pamięci */
  }
}

function set(patch: Partial<State>) {
  state = { ...state, ...patch }
  persist()
  listeners.forEach(l => l())
}
function setJob(patch: Partial<BulkJob>) {
  if (!state.job) return
  set({ job: { ...state.job, ...patch } })
}

// Odtworzenie po odświeżeniu strony: przerwane okresy wracają jako „czeka”, żeby dało się wznowić
if (typeof window !== 'undefined') {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const s = JSON.parse(raw)
      if (s?.companyId && Array.isArray(s.chunks)) {
        state.job = {
          companyId: s.companyId,
          companyName: s.companyName,
          chunks: s.chunks.map((c: ChunkState) => (c.status === 'running' ? { ...c, status: 'waiting' } : c)),
          busy: false,
          waitInfo: null,
          blocker: s.blocker ?? null,
          noConnection: false,
          resultSeen: !!s.resultSeen,
        }
      }
    }
  } catch {
    /* uszkodzony zapis – pomijamy */
  }
  window.addEventListener('beforeunload', e => {
    // Zamknięcie karty przerywa pobieranie (wznowić można później), więc ostrzegamy
    if (state.job?.busy) {
      e.preventDefault()
      e.returnValue = ''
    }
  })
}

export function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}
const getSnapshot = () => state
const getServerSnapshot = (): State => ({ job: null, modalOpen: false })

export function useKsefBulk() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}

/** Okresy, które czekają albo zostały przerwane (np. zamknięciem karty) – do „Wznów”. */
export const pendingCount = (job: BulkJob | null) =>
  job ? job.chunks.filter(c => c.status === 'waiting' || c.status === 'running').length : 0

export function setModalOpen(open: boolean) {
  if (state.modalOpen === open) return
  // Wynik oglądany w oknie nie musi już wisieć we wskaźniku
  if (open && state.job && !state.job.busy) set({ modalOpen: open, job: { ...state.job, resultSeen: true } })
  else set({ modalOpen: open })
}

/** Wskaźnik → „Pokaż”: strona importu otwiera okno (także gdy już na niej jesteśmy). */
export function requestOpenModal() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(OPEN_EVENT))
}
export const OPEN_MODAL_EVENT = OPEN_EVENT

export function cancelBulk() {
  cancelled = true
}

export function dismissBulk() {
  if (state.job?.busy) return
  set({ job: null })
}

export function clearNoConnection() {
  setJob({ noConnection: false })
}

/** Prośba o powiadomienie systemowe po zakończeniu (przy minimalizacji okna). */
export function askNotificationPermission() {
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default')
      void Notification.requestPermission()
  } catch {
    /* przeglądarka bez powiadomień */
  }
}

function notifyDone(text: string) {
  try {
    if (
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted' &&
      (document.hidden || !state.modalOpen)
    ) {
      new Notification('Import z KSeF zakończony', { body: text, icon: '/icons/misk-a-192.png' })
    }
  } catch {
    /* np. iOS bez powiadomień – zostaje komunikat w programie */
  }
}

type SyncResult = Record<string, any>
async function postSync(companyId: string, body: Record<string, unknown>): Promise<SyncResult> {
  try {
    const res = await fetch('/api/ksef/inbox/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company_id: companyId, ...body }),
    })
    return await res.json().catch(() => ({ error: `Błąd serwera (${res.status})` }))
  } catch {
    return { error: 'Brak połączenia z internetem' }
  }
}

/**
 * Pobiera po kolei okresy (paczki po 3 miesiące). Okresy „done” pomija – tak działa „Wznów”
 * i „Ponów nieudane”. Zwraca od razu, gdy inny import już trwa.
 */
export async function startBulk(companyId: string, companyName: string | undefined, startList: ChunkState[]) {
  if (state.job?.busy) return
  const list = startList.map(c => ({ ...c }))
  cancelled = false
  set({
    job: {
      companyId,
      companyName,
      chunks: [...list],
      busy: true,
      waitInfo: null,
      blocker: null,
      noConnection: false,
      resultSeen: false,
    },
  })
  let stopped: string | null = null
  let noConnection = false
  let total = 0
  try {
    for (let i = 0; i < list.length; i++) {
      if (list[i].status === 'done') continue
      if (cancelled) break
      list[i] = { ...list[i], status: 'running', message: undefined }
      setJob({ chunks: [...list] })
      for (let attempt = 0; attempt < 4; attempt++) {
        const json = await postSync(companyId, { mode: 'range', date_from: list[i].from, date_to: list[i].to })
        if (json.rateLimited) {
          // KSeF ogranicza liczbę zapytań — czekamy i ponawiamy ten sam okres
          const wait = Math.min(Number(json.retryAfter) || 60, 15 * 60)
          for (let s = wait; s > 0; s--) {
            if (cancelled) break
            setJob({
              waitInfo: `KSeF ogranicza liczbę zapytań. Ponowię za ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`,
            })
            await sleep(1000)
          }
          setJob({ waitInfo: null })
          if (cancelled) break
          continue
        }
        if (json.noConnection) {
          noConnection = true
          stopped = json.message || 'Firma nie jest połączona z KSeF'
          list[i] = { ...list[i], status: 'waiting', message: 'Brak połączenia z KSeF' }
          break
        }
        if (json.noPermission || json.status === 'skipped' || json.error) {
          // Ponawianie kolejnych okresów nic nie da — zatrzymujemy się od razu
          stopped = json.message || json.error || 'Nie można pobrać faktur z KSeF'
          list[i] = {
            ...list[i],
            status: 'error',
            message: json.noPermission ? 'Brak uprawnień w KSeF' : (stopped ?? undefined),
          }
          break
        }
        const ok = json.status === 'ok' || json.status === 'partial'
        list[i] = {
          ...list[i],
          status: ok ? 'done' : 'error',
          created: json.created ?? 0,
          fetched: json.fetched ?? 0,
          message: json.status === 'ok' ? undefined : json.message || json.error,
        }
        total += json.created ?? 0
        break
      }
      if (list[i].status === 'running')
        list[i] = {
          ...list[i],
          status: cancelled ? 'waiting' : 'error',
          message: cancelled ? 'Zatrzymano' : 'Przerwano',
        }
      setJob({ chunks: [...list] })
      if (stopped) break
    }
  } finally {
    setJob({ busy: false, waitInfo: null, chunks: [...list] })
  }

  const allNew = list.reduce((s, c) => s + (c.created ?? 0), 0)
  if (noConnection) {
    setJob({ noConnection: true, blocker: null })
    if (!state.modalOpen) toast.error('Pobieranie z KSeF wstrzymane: firma nie jest połączona z KSeF')
  } else if (stopped) {
    setJob({ blocker: stopped })
    toast.error('Nie pobrano faktur: brak dostępu do KSeF dla tej firmy')
    notifyDone(stopped)
  } else {
    const errs = list.filter(c => c.status === 'error').length
    if (errs) {
      toast.warning(`Pobrano ${allNew} nowych faktur z KSeF. ${errs} okres(y) z błędem — możesz ponowić.`)
      notifyDone(`Pobrano ${allNew} nowych faktur. ${errs} okres(y) z błędem.`)
    } else if (!cancelled) {
      toast.success(`Gotowe. Pobrano ${allNew} nowych faktur z KSeF`)
      notifyDone(`Pobrano ${allNew} nowych faktur.`)
    }
  }
  if (state.modalOpen) setJob({ resultSeen: true })
  if (typeof window !== 'undefined' && (total > 0 || !cancelled)) {
    window.dispatchEvent(new CustomEvent(BULK_DONE_EVENT, { detail: { companyId } }))
    if (total > 0) window.dispatchEvent(new CustomEvent('ksef-synced', { detail: { companyId, created: total } }))
  }
}

/** Wznawia przerwane i ponawia nieudane okresy tego samego importu. */
export function resumeBulk() {
  const j = state.job
  if (!j || j.busy) return
  void startBulk(
    j.companyId,
    j.companyName,
    j.chunks.map(c => (c.status === 'done' ? c : { ...c, status: 'waiting' as const, message: undefined })),
  )
}
