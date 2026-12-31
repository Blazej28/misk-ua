'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Loader2, Users } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import type { TeamRow } from '@/lib/office/team-core'

/** Zarządzanie biurem → „Zespół i obciążenie” (/biuro/zespol): liczby na osobę z biura. */
export function TeamPage() {
  const [rows, setRows] = useState<TeamRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    fetch('/api/office/zespol', { cache: 'no-store' })
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!alive) return
        if (!r.ok) setError(j.error || 'Nie udało się wczytać danych zespołu')
        else setRows(j.rows ?? [])
      })
      .catch(() => alive && setError('Nie udało się wczytać danych zespołu'))
    return () => {
      alive = false
    }
  }, [])

  const num = (n: number, warn = false) => (
    <td className={`px-3 py-2 text-right tabular-nums ${n && warn ? 'font-semibold text-red-600' : ''}`}>
      {n || <span className="text-muted-foreground">0</span>}
    </td>
  )

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <Users className="h-6 w-6" /> Zespół i obciążenie
        </h1>
        <p className="text-sm text-muted-foreground">
          Ilu klientów i ile spraw ma dziś każda osoba z biura. Klient liczy się u osoby, która jest jego opiekunem
          księgowym na{' '}
          <Link href="/companies/statusy" className="underline">
            Tablicy statusów
          </Link>
          . Na górze osoby z największą liczbą spraw po terminie.
        </p>
      </div>

      {error ? (
        <Card>
          <CardContent className="p-4 text-sm text-red-600">{error}</CardContent>
        </Card>
      ) : !rows ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
        </div>
      ) : !rows.length ? (
        <Card>
          <CardContent className="p-4 text-sm text-muted-foreground">Brak osób z biura u klientów.</CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Osoba</th>
                  <th className="px-3 py-2 text-right font-medium">Klienci</th>
                  <th
                    className="px-3 py-2 text-right font-medium"
                    title="Podatki i ZUS z terminem w ciągu 3 dni, jeszcze niewysłane klientowi"
                  >
                    Kwoty do wysłania
                  </th>
                  <th
                    className="px-3 py-2 text-right font-medium"
                    title="Wysłane klientowi, a klient jeszcze nie zapłacił"
                  >
                    Niezapłacone
                  </th>
                  <th className="px-3 py-2 text-right font-medium">Po terminie</th>
                  <th className="px-3 py-2 text-right font-medium">Zadania</th>
                  <th className="px-3 py-2 text-right font-medium">Zadania po terminie</th>
                  <th
                    className="px-3 py-2 text-right font-medium"
                    title="Druga para oczu: pliki czekające na sprawdzenie przez tę osobę"
                  >
                    Do sprawdzenia
                  </th>
                  <th className="px-3 py-2 text-right font-medium" title="Pliki tej osoby odesłane „Do poprawy”">
                    Do poprawy
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id ?? 'none'} className={`border-b last:border-0 ${r.id ? '' : 'bg-amber-50/60'}`}>
                    <td className="px-3 py-2">{r.id ? r.name : <span className="italic">{r.name}</span>}</td>
                    {num(r.clients)}
                    {num(r.toSend)}
                    {num(r.unpaid)}
                    {num(r.overdue, true)}
                    {num(r.tasksOpen)}
                    {num(r.tasksOverdue, true)}
                    {num(r.reviewsWaiting)}
                    {num(r.reviewsToFix)}
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
      <p className="text-xs text-muted-foreground">
        Zadania to zadania dopisane w „Na dziś” przy klientach. Przydział klientów zmienisz w kolumnie „Opiekun
        księgowy” na Tablicy statusów, a na czas urlopu – „Zastępstwo na urlop” na ekranie „Dziś”.
      </p>
    </div>
  )
}
