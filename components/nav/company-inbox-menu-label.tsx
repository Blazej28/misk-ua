'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { Check, Copy, Mail } from 'lucide-react'
import { toast } from 'sonner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

const TEXTS = {
  label: 'Adres e-mail firmy',
  hint: 'To indywidualny adres Twojego konta firmowego. Podawaj go kontrahentom jako adres firmy do faktur i dokumentów albo przekaż na niego maila z dokumentem – trafi do tej firmy w aplikacji.',
  copy: 'Kopiuj adres',
  copied: 'Skopiowano. Podawaj ten adres kontrahentom jako adres firmy do faktur i dokumentów.',
  copyError: 'Nie udało się skopiować adresu',
}

/*
 * Adres trzymamy we wspólnym magazynie (pamięć + localStorage), a nie w samym menu:
 * treść menu montuje się dopiero po kliknięciu avatara, więc wcześniej po każdym odświeżeniu strony
 * menu najpierw pokazywało e-mail osoby, a po odpowiedzi serwera podmieniało go na adres firmy (skok układu).
 * Teraz nagłówek pobiera adres od razu przy wczytaniu strony (usePrefetchMenuInboxAddress),
 * ostatni znany adres jest od razu z localStorage, a do pierwszej odpowiedzi menu pokazuje szkielet tej samej ramki.
 */
type Entry = string | null // null = potwierdzone, że adresu nie ma (wtedy e-mail osoby)
const LS_PREFIX = 'misk:menu-inbox-address:'
const cache = new Map<string, Entry>()
const inflight = new Set<string>()
const listeners = new Set<() => void>()

function storeKey(companyId: string | null, personal: boolean, userEmail: string): string | null {
  if (personal) return `personal|${userEmail}`
  return companyId ? `${userEmail}|${companyId}` : null
}

function readEntry(key: string): Entry | undefined {
  if (cache.has(key)) return cache.get(key)
  try {
    const v = window.localStorage.getItem(LS_PREFIX + key)
    if (v !== null) {
      const e = v === '' ? null : v
      cache.set(key, e)
      return e
    }
  } catch {}
  return undefined
}

function writeEntry(key: string, e: Entry) {
  cache.set(key, e)
  try {
    window.localStorage.setItem(LS_PREFIX + key, e ?? '')
  } catch {}
  listeners.forEach(l => l())
}

function loadAddress(key: string, companyId: string | null, personal: boolean) {
  if (inflight.has(key)) return
  inflight.add(key)
  const url = personal
    ? '/api/konto-prywatne/wydatki?only=inbox'
    : `/api/documents/email-inbox?companyId=${encodeURIComponent(companyId ?? '')}&only=address`
  fetch(url, { cache: 'no-store' })
    .then(r => {
      if (r.ok) return r.json()
      // 4xx = brak firmy/dostępu → e-mail osoby; błąd serwera nie kasuje zapamiętanego adresu
      if (r.status < 500) return null
      throw new Error(String(r.status))
    })
    .then((d: { address?: string | null; inbox?: string | null } | null) => {
      const a = (personal ? d?.inbox : d?.address) ?? null
      if (readEntry(key) !== a) writeEntry(key, a)
    })
    .catch(() => {
      // Brak sieci: zostaje ostatni znany adres; bez niego – e-mail osoby zamiast wiecznego szkieletu
      if (readEntry(key) === undefined) writeEntry(key, null)
    })
    .finally(() => inflight.delete(key))
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

/** Nagłówek: pobiera adres od razu przy wczytaniu strony i po zmianie firmy, zanim ktoś otworzy menu konta */
export function usePrefetchMenuInboxAddress(companyId: string | null, userEmail: string, personal = false) {
  const key = storeKey(companyId, personal, userEmail)
  useEffect(() => {
    if (key) loadAddress(key, companyId, personal)
  }, [key, companyId, personal])
}

/**
 * Menu konta (avatar w prawym górnym rogu): adres e-mail bieżącej firmy do przekazywania dokumentów
 * (<nazwa-firmy>@pl.misk.work) z przyciskiem „Kopiuj”. Zmienia się razem z firmą w przełączniku.
 * Część „Prywatne” (personal): prywatny adres konta (<imię.nazwisko>@pl.misk.work) na rachunki do „Moich finansów”.
 * Bez adresu (brak firmy, brak dostępu do dokumentów, brak konta prywatnego) pokazuje e-mail osoby, jak wcześniej.
 */
export function CompanyInboxMenuLabel({
  companyId,
  userEmail,
  personal = false,
}: {
  companyId: string | null
  userEmail: string
  personal?: boolean
}) {
  const key = storeKey(companyId, personal, userEmail)
  const entry = useSyncExternalStore(
    subscribe,
    () => (key ? readEntry(key) : null),
    () => undefined,
  )
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    // Treść menu montuje się przy każdym otwarciu – odświeżamy w tle (np. po zmianie adresu w Ustawieniach)
    if (key) loadAddress(key, companyId, personal)
  }, [key, companyId, personal])

  if (entry === undefined) {
    // Pierwsze wczytanie bez zapamiętanego adresu: szkielet tej samej ramki, bez e-maila osoby i bez skoku
    return (
      <div className="mt-1.5 rounded-lg border bg-muted/40 px-2 py-1.5" aria-busy="true">
        <div className="flex items-center gap-1 text-[11px] font-normal text-muted-foreground">
          <Mail className="h-3 w-3" />
          {TEXTS.label}
        </div>
        <div className="flex items-center gap-1.5">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="h-3.5 w-full animate-pulse rounded bg-muted" />
            <div className="h-3.5 w-2/3 animate-pulse rounded bg-muted" />
          </div>
          <div className="h-7 w-[74px] shrink-0 animate-pulse rounded-md bg-muted" />
        </div>
      </div>
    )
  }

  const address = entry
  if (!address) return <span className="text-xs font-normal text-muted-foreground">{userEmail}</span>

  const copy = async (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    try {
      await navigator.clipboard.writeText(address)
      setCopied(true)
      toast.success(TEXTS.copied)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error(TEXTS.copyError)
    }
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="mt-1.5 rounded-lg border bg-muted/40 px-2 py-1.5">
          <div className="flex items-center gap-1 text-[11px] font-normal text-muted-foreground">
            <Mail className="h-3 w-3" />
            {TEXTS.label}
          </div>
          <div className="flex items-center gap-1.5">
            <span className="min-w-0 flex-1 break-all font-mono text-xs font-normal" data-no-i18n>
              {address}
            </span>
            <button
              type="button"
              onClick={copy}
              onPointerDown={e => e.stopPropagation()}
              aria-label={TEXTS.copy}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border bg-background px-2 text-xs font-medium hover:bg-accent"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              Kopiuj
            </button>
          </div>
        </div>
      </TooltipTrigger>
      <TooltipContent side="left" className="max-w-[240px] text-xs">
        {TEXTS.hint}
      </TooltipContent>
    </Tooltip>
  )
}
