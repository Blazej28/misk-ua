import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import type { EsfIntro } from '@/lib/gl/e-sprawozdanie'
import type { KrsData } from '@/lib/gl/krs-package'
import type { Statements } from '@/lib/gl/ledger'
import type { PreviousYear } from '@/lib/gl/previous-year'
import type { StatementForm } from '@/lib/gl/statement-notes'

/** Odpowiedź GET /api/ksiegowosc/e-sprawozdanie – wspólna dla zakładek „e-Sprawozdanie” i „Zatwierdzenie i KRS”. */
export interface StatementPayload {
  ready: boolean
  canEdit: boolean
  missing: string[]
  subject: { name: string; nip: string; krs: string | null; legalForm: string | null }
  from: string
  to: string
  intro: EsfIntro
  introMikro: EsfIntro
  saved: { statement: StatementForm | null; previous: PreviousYear | null; krs: KrsData }
  hasEntries: boolean
  current: Statements
  ledgerPrevious: Statements | null
  opening: Record<string, number> | null
  assetsText: string
}

/** Zapis w toku: zakładka otwarta zaraz po zmianie czeka na niego, żeby nie wczytać starych danych. */
let pending: Promise<unknown> = Promise.resolve()

export async function loadStatement(companyId: string, year: number): Promise<StatementPayload> {
  await pending
  const res = await fetch(`/api/ksiegowosc/e-sprawozdanie?company_id=${companyId}&year=${year}`, { cache: 'no-store' })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || 'Nie udało się wczytać')
  return json
}

async function post(companyId: string, year: number, section: 'statement' | 'previous' | 'krs', data: unknown) {
  const res = await fetch('/api/ksiegowosc/e-sprawozdanie', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ company_id: companyId, year, section, data }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || 'Nie udało się zapisać')
}

export function saveStatement(...args: Parameters<typeof post>): Promise<void> {
  const run = post(...args)
  pending = run.catch(() => {})
  return run
}

/**
 * Niezapisane zmiany: przy przejściu do innej zakładki zapisują się same, przy zamykaniu strony przeglądarka pyta.
 * `value` – dane na ekranie, `save` – zapis tych danych (null = nie ma czego albo nie wolno zapisać).
 * Zwraca funkcję, którą woła się po wczytaniu i po udanym zapisie („to jest stan z bazy”).
 */
export function useUnsaved(value: unknown, save: (() => Promise<unknown>) | null): (saved: unknown) => void {
  const clean = useRef<string | null>(null)
  const now = useRef({ json: '', save })
  useEffect(() => {
    now.current = { json: JSON.stringify(value), save }
  })
  useEffect(() => {
    const dirty = () => clean.current !== null && !!now.current.save && clean.current !== now.current.json
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty()) e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      window.removeEventListener('beforeunload', warn)
      if (dirty()) now.current.save!().catch(e => toast.error((e as Error).message))
    }
  }, [])
  return saved => {
    clean.current = JSON.stringify(saved)
  }
}

export const amountText = (n: number | undefined) => (n ? n.toFixed(2).replace('.', ',') : '')
