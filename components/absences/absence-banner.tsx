'use client'

import { useEffect, useState } from 'react'
import { Plane, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/lib/context'
import { cn } from '@/lib/utils'
import { rangeLabel, type PlannedAbsence } from '@/lib/absences/core'
import { AT } from '@/lib/absences/texts'
import { setCalLayout, setCalSheet, useCalPanel } from '@/components/cal-panel/layout-store'
import { COUNTRY } from '@/lib/przechowalnia/country'

const SS_KEY = 'misk:absence-banner-closed'
const todayLocal = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: COUNTRY.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

/**
 * Pasek „Planowana nieobecność: Agnieszka 21.12–04.01” nad treścią strony – nieobecności z bieżącego miesiąca
 * (jeszcze trwające albo przyszłe). Gdy panel kalendarza jest widoczny z boku, pasek jest tylko na węższych ekranach.
 * Zamknięty krzyżykiem nie wraca do końca sesji przeglądarki (dla tej firmy i tego dnia).
 */
export function AbsenceBanner() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id ?? null
  const { layout } = useCalPanel()
  const [list, setList] = useState<PlannedAbsence[]>([])
  const [closed, setClosed] = useState(true)
  const today = todayLocal()
  const closeKey = `${companyId}:${today}`

  useEffect(() => {
    if (!companyId) return setList([])
    try {
      setClosed(window.sessionStorage.getItem(SS_KEY) === closeKey)
    } catch {
      setClosed(false)
    }
    const monthEnd = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0))
      .toISOString()
      .slice(0, 10)
    const q = new URLSearchParams({ company_id: companyId, from: today, to: monthEnd })
    let alive = true
    fetch(`/api/nieobecnosci?${q}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => alive && setList(j?.absences ?? []))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [companyId, today, closeKey])

  if (closed || !list.length) return null
  const panelShown = layout.side !== 'hidden' && !layout.collapsed
  const shown = list.slice(0, 3)

  return (
    <div
      className={cn(
        'mb-3 flex items-start gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-900 dark:border-orange-900 dark:bg-orange-950/30 dark:text-orange-100 print:hidden',
        panelShown && 'xl:hidden',
      )}
    >
      <Plane className="mt-0.5 h-4 w-4 shrink-0 text-orange-700 dark:text-orange-400" />
      <div className="min-w-0 flex-1">
        <span className="font-semibold">{AT.bannerTitle}: </span>
        {shown.map((a, i) => (
          <span key={a.id}>
            {i > 0 && ' · '}
            {a.personName} <span className="whitespace-nowrap tabular-nums">{rangeLabel(a.from, a.to)}</span>
          </span>
        ))}
        {list.length > shown.length && <span> · {AT.bannerMore(list.length - shown.length)}</span>}
        <button
          type="button"
          className="ml-2 text-xs font-medium underline underline-offset-2"
          onClick={() => {
            if (window.matchMedia('(min-width: 1280px)').matches)
              setCalLayout(l => ({ ...l, side: l.side === 'hidden' ? 'right' : l.side, collapsed: false }))
            else setCalSheet(true)
          }}
        >
          {AT.showCalendar}
        </button>
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6 shrink-0 text-orange-700 hover:bg-orange-100"
        aria-label={AT.cancel}
        onClick={() => {
          setClosed(true)
          try {
            window.sessionStorage.setItem(SS_KEY, closeKey)
          } catch {
            /* prywatny tryb przeglądarki */
          }
        }}
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  )
}
