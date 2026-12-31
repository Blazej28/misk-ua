'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useMemo, useState } from 'react'
import { History, Loader2 } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { roleLabel } from '@/lib/team'

interface Entry {
  id: string
  at: string
  who: string
  role: string
  seconds: number
  active: boolean
  loggedOut: boolean
  device: string
}

const LOCALE = 'uk-UA'
const T = {
  title: 'Історія входів',
  description:
    'Хто з осіб із доступом до цієї компанії входив у MiSK, коли, скільки тривав сеанс і з якого пристрою. Тривалість сеансу рахується від входу до виходу або до останнього моменту, коли застосунок був відкритий на екрані. Історія записується з 07.12.2026.',
  loading: 'Завантаження…',
  error: 'Не вдалося завантажити історію входів',
  empty: 'Від запуску історії входів ще ніхто не входив.',
  all: 'Усі особи',
  person: 'Особа',
  now: 'триває зараз',
  under1: 'менше 1 хв',
  min: 'хв',
  h: 'год',
  loggedOut: 'вихід',
  noLogout: 'без виходу',
  devices: { phone: 'Телефон', tablet: 'Планшет', desktop: 'Комп’ютер' } as Record<string, string>,
  more: 'Показати більше',
}

function duration(seconds: number): string {
  const m = Math.floor(seconds / 60)
  if (m < 1) return T.under1
  if (m < 60) return `${m} ${T.min}`
  const h = Math.floor(m / 60)
  return `${h} ${T.h} ${String(m % 60).padStart(2, '0')} ${T.min}`
}

function device(code: string): string {
  const [kind, browser] = code.split('|')
  const k = T.devices[kind] ?? ''
  return [k, browser].filter(Boolean).join(' · ')
}

/** Firma → Dostępy firmy: historia logowań osób z dostępem do firmy (kto, kiedy, jak długo). */
export function LoginHistory({ companyId }: { companyId: string }) {
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [who, setWho] = useState('')
  const [limit, setLimit] = useState(30)

  useEffect(() => {
    let alive = true
    setEntries(null)
    setError(null)
    fetch(`/api/team/logins?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(r => r.json())
      .then(d => {
        if (!alive) return
        if (d?.success) setEntries(d.entries ?? [])
        else setError(d?.error || T.error)
      })
      .catch(() => alive && setError(T.error))
    return () => {
      alive = false
    }
  }, [companyId])

  const names = useMemo(
    () => [...new Set((entries ?? []).map(e => e.who))].sort((a, b) => a.localeCompare(b, LOCALE)),
    [entries],
  )
  const shown = (entries ?? []).filter(e => !who || e.who === who)

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <History className="h-5 w-5" /> {T.title}
        </CardTitle>
        <CardDescription>{T.description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : entries === null ? (
          <p className="flex items-center text-sm text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {T.loading}
          </p>
        ) : entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">{T.empty}</p>
        ) : (
          <>
            {names.length > 1 && (
              <label className="flex items-center gap-2 text-sm">
                <span className="text-muted-foreground">{T.person}:</span>
                <select
                  className="rounded-md border bg-background px-2 py-1 text-sm"
                  value={who}
                  onChange={e => {
                    setWho(e.target.value)
                    setLimit(30)
                  }}
                >
                  <option value="">{T.all}</option>
                  {names.map(n => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <ul className="divide-y text-sm">
              {shown.slice(0, limit).map(e => (
                <li key={e.id} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-center sm:gap-4">
                  <span className="shrink-0 tabular-nums text-muted-foreground sm:w-36">
                    {new Date(e.at).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' })}
                  </span>
                  <span className="min-w-0 shrink-0 sm:w-48">
                    <span className="font-medium">{e.who}</span>
                    {e.role && <span className="block text-xs text-muted-foreground">{roleLabel(e.role)}</span>}
                  </span>
                  <span className="shrink-0 tabular-nums sm:w-32">
                    {e.active ? (
                      <span className="font-medium text-emerald-700 dark:text-emerald-400">● {T.now}</span>
                    ) : (
                      <>
                        {duration(e.seconds)}
                        <span className="block text-xs text-muted-foreground">
                          {e.loggedOut ? T.loggedOut : T.noLogout}
                        </span>
                      </>
                    )}
                  </span>
                  <span className="min-w-0 break-words text-muted-foreground">{device(e.device)}</span>
                </li>
              ))}
            </ul>
            {shown.length > limit && (
              <button
                type="button"
                className="text-sm font-medium text-primary hover:underline"
                onClick={() => setLimit(l => l + 50)}
              >
                {T.more}
              </button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
