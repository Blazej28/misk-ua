'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import { Loader2, ShieldCheck } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

interface Entry {
  id: string
  at: string
  who: string
  what: string
}

/** Firma → Dostępy firmy: kto z obsługi MiSK wchodził w tę firmę, kiedy i po co (regulamin § 10a). */
export function SupportAccessLog({ companyId }: { companyId: string }) {
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setEntries(null)
    setError(null)
    fetch(`/api/team/support-access?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(r => r.json())
      .then(d => {
        if (!alive) return
        if (d?.success) setEntries(d.entries ?? [])
        else setError(d?.error || 'Nie udało się wczytać dziennika')
      })
      .catch(() => alive && setError('Nie udało się wczytać dziennika'))
    return () => {
      alive = false
    }
  }, [companyId])

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <ShieldCheck className="h-5 w-5" /> Dziennik dostępu obsługi MiSK
        </CardTitle>
        <CardDescription>
          Każde wejście osoby z obsługi MiSK do danych tej firmy: kto, kiedy i w jakim celu. Obsługa zagląda do danych
          tylko w celach z regulaminu (§ 10a).
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : entries === null ? (
          <p className="flex items-center text-sm text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Wczytywanie…
          </p>
        ) : entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">Brak wejść obsługi MiSK w tę firmę.</p>
        ) : (
          <ul className="divide-y text-sm">
            {entries.map(e => (
              <li key={e.id} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:gap-4">
                <span className="shrink-0 tabular-nums text-muted-foreground sm:w-36">
                  {new Date(e.at).toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short' })}
                </span>
                <span className="shrink-0 font-medium sm:w-40">{e.who}</span>
                <span className="min-w-0 break-words">{e.what}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
