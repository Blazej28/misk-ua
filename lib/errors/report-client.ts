'use client'

import { toast } from 'sonner'
import { cleanErrorMessage, type ErrorSource } from './report-core'

/**
 * Przeglądarka: każdy czerwony komunikat (toast.error) i błąd strony/skryptu trafia do /api/errors,
 * żeby administrator widział w /nimda/bledy, co komu nie zadziałało (kto, firma, ekran, treść).
 * Te same komunikaty powtórzone w ciągu 30 s liczymy raz.
 */

let path = ''
let companyId: string | null = null
let installed = false
const queue: {
  message: string
  source: ErrorSource
  path: string
  company_id: string | null
  detail?: Record<string, string>
}[] = []
const lastSent = new Map<string, number>()
let timer: number | null = null

export function setErrorContext(p: string, company: string | null) {
  path = p
  companyId = company
}

export function reportUserError(message: unknown, source: ErrorSource = 'toast', detail?: Record<string, string>) {
  const m = cleanErrorMessage(message)
  if (!m) return
  const key = `${source}|${path}|${m}`
  const now = Date.now()
  if (now - (lastSent.get(key) ?? 0) < 30_000) return
  lastSent.set(key, now)
  queue.push({ message: m, source, path, company_id: companyId, detail })
  if (timer === null) timer = window.setTimeout(flush, 1500)
}

function flush() {
  timer = null
  const errors = queue.splice(0, 10)
  if (!errors.length) return
  const body = JSON.stringify({ errors })
  void fetch('/api/errors', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: true,
  }).catch(() => null)
  if (queue.length) timer = window.setTimeout(flush, 1500)
}

/** Raz na kartę: podpina się pod toast.error i pod nieobsłużone błędy skryptów. Zwraca funkcję sprzątającą. */
export function installErrorReporting(): () => void {
  if (installed || typeof window === 'undefined') return () => undefined
  installed = true
  const original = toast.error
  const patched = ((message: Parameters<typeof toast.error>[0], data?: Parameters<typeof toast.error>[1]) => {
    if (typeof message === 'string')
      reportUserError(message, 'toast', typeof data?.description === 'string' ? { opis: data.description } : undefined)
    return original(message, data)
  }) as typeof toast.error
  toast.error = patched
  const onError = (e: ErrorEvent) => {
    // Błędy z rozszerzeń przeglądarki i skryptów z innych domen („Script error.”) pomijamy
    if (!e.message || e.message === 'Script error.' || (e.filename && !e.filename.startsWith(window.location.origin)))
      return
    reportUserError(e.message, 'script', { plik: `${e.filename.replace(window.location.origin, '')}:${e.lineno}` })
  }
  const onRejection = (e: PromiseRejectionEvent) => {
    const r = e.reason as { name?: string; message?: string } | undefined
    if (r?.name === 'AbortError') return
    reportUserError(r?.message ?? r, 'script')
  }
  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onRejection)
  window.addEventListener('pagehide', flush)
  return () => {
    toast.error = original
    installed = false
    window.removeEventListener('error', onError)
    window.removeEventListener('unhandledrejection', onRejection)
    window.removeEventListener('pagehide', flush)
  }
}
