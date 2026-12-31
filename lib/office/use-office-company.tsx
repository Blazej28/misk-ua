'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Building2 } from 'lucide-react'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { SearchableSelect } from '@/components/ui/searchable-select'

/**
 * Firma biura księgowej w Panelu biura (Czas pracy i rentowność, Liczniki dokumentów, Fakturowanie biura).
 * Ten sam wybór co w „Przesyłkach biura” (localStorage `misk_office_company:<userId>`, per konto, ta przeglądarka).
 * NONE = „Nie mam osobnej firmy biura”.
 */
export type OfficeCompany = { id: string; name: string; nip: string | null; role: string }
export const OFFICE_NONE = '__none__'

/** Lista firm biura raz na kartę (Poczta wczytuje ją w menu i na stronie). */
type OfficeList = { companies: OfficeCompany[]; suggested: string | null }
let cachedList: OfficeList | null = null

const keyFor = (userId: string) => `misk_office_company:${userId}`
const EVENT = 'misk-office-company'

function readChoice(userId: string): string | null {
  try {
    return localStorage.getItem(keyFor(userId))
  } catch {
    return null
  }
}

/** enabled = false: nic nie wczytuje (np. Poczta poza Panelem księgowej). */
export function useOfficeCompany(enabled = true) {
  const { currentUser } = useApp()
  const userId = currentUser?.id ?? null
  const [loaded, setLoaded] = useState<OfficeList | null>(() => cachedList)
  const [error, setError] = useState<string | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const [chosenFor, setChosenFor] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled) return
    let alive = true
    fetch('/api/office/my-office', { cache: 'no-store' })
      .then(r => r.json())
      .then((d: { success?: boolean; companies?: OfficeCompany[]; suggested?: string | null; error?: string }) => {
        if (!d.success) throw new Error(d.error || 'Не вдалося завантажити компанії')
        cachedList = { companies: d.companies ?? [], suggested: d.suggested ?? null }
        if (alive) setLoaded(cachedList)
      })
      .catch((e: Error) => alive && setError(e.message))
    return () => {
      alive = false
    }
  }, [enabled])
  useEffect(() => {
    if (!userId) return
    setChosen(readChoice(userId))
    setChosenFor(userId)
    const on = () => setChosen(readChoice(userId))
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [userId])

  const choose = useCallback(
    (id: string | null) => {
      if (!userId) return
      try {
        if (id) localStorage.setItem(keyFor(userId), id)
        else localStorage.removeItem(keyFor(userId))
      } catch {}
      setChosen(id)
      window.dispatchEvent(new Event(EVENT))
    },
    [userId],
  )

  const list = loaded?.companies ?? null
  // Bez wyboru tylko firma, co do której serwer ma pewność. Jedyna firma Właściciela bywa klientem dodanym przez
  // księgową, a wtedy faktury biura wystawiałby klient
  const office = useMemo(() => {
    if (!loaded || chosen === OFFICE_NONE) return null
    return loaded.companies.find(c => c.id === chosen) ?? loaded.companies.find(c => c.id === loaded.suggested) ?? null
  }, [loaded, chosen])

  /** Trzeba zapytać, która firma to biuro: nie ma wyboru ani pewnej podpowiedzi. */
  const needsChoice = !!list && list.length > 0 && !office && chosen !== OFFICE_NONE
  return {
    list,
    office,
    loading: enabled && ((!list && !error) || (!!userId && chosenFor !== userId)),
    error,
    needsChoice,
    none: chosen === OFFICE_NONE,
    choose,
  }
}

/** Pasek „Firma biura: … · NIP …” z wyborem, gdy nie wiadomo, która firma to biuro. */
export function OfficeCompanyBar({ state, hint }: { state: ReturnType<typeof useOfficeCompany>; hint?: string }) {
  const [changing, setChanging] = useState(false)
  const { list, office, needsChoice, choose } = state
  if (!list || list.length === 0) return null
  if (needsChoice || changing) {
    return (
      <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
        <p className="font-medium">Яка компанія – ваше бюро?</p>
        <p className="text-muted-foreground">
          Компанія бюро виставляє рахунки клієнтам і сама не рахується клієнтом. Виберіть своє бюро, а не компанію, яку
          обслуговуєте. Компанії клієнтів залишаються без змін.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-64">
            <SearchableSelect
              aria-label="Компанія бюро"
              placeholder="Виберіть компанію бюро"
              value={office?.id ?? ''}
              options={list.map(c => ({
                value: c.id,
                label: c.nip ? `${c.name} · NIP ${c.nip}` : c.name,
              }))}
              onChange={id => {
                choose(id)
                setChanging(false)
              }}
            />
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              choose(OFFICE_NONE)
              setChanging(false)
            }}
          >
            У мене немає окремої компанії бюро
          </Button>
        </div>
      </div>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      <Building2 className="h-4 w-4" />
      {office ? (
        <span>
          Компанія бюро: <b className="text-foreground">{office.name}</b>
          {office.nip ? ` · код ${office.nip}` : ''}
          {hint ? ` – ${hint}` : ''}
        </span>
      ) : (
        <span>Без окремої компанії бюро – усі компанії рахуються клієнтами.</span>
      )}
      {(list.length > 1 || !office) && (
        <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setChanging(true)}>
          Змінити компанію бюро
        </Button>
      )}
    </div>
  )
}
