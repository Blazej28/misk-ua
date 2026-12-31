'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, RefreshCw } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import type { JournalEntry } from '@/lib/nimda/superadmin-journal'

const fmt = (s: string) =>
  new Date(s).toLocaleString(APP_LOCALE, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

/** Superadmin: kto z administracji, kiedy i w jakiej firmie wchodził (z powodem) i co zmieniał – także w „Widoku jako”. */
export default function SuperadminJournalPage() {
  const [days, setDays] = useState(7)
  const [rows, setRows] = useState<JournalEntry[] | null>(null)
  const [meta, setMeta] = useState<{ actionsMissing: boolean; truncated: boolean }>({
    actionsMissing: false,
    truncated: false,
  })
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<'all' | 'wejscie' | 'zmiana'>('all')

  const load = useCallback(async () => {
    setError(null)
    setRows(null)
    try {
      const res = await fetch(`/api/nimda/dziennik-superadmina?days=${days}`, { cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.success) throw new Error(json.error || 'Nie udało się pobrać dziennika')
      setRows(json.entries)
      setMeta({ actionsMissing: !!json.actionsMissing, truncated: !!json.truncated })
    } catch (e) {
      setError((e as Error).message)
      setRows([])
    }
  }, [days])

  useEffect(() => {
    void load()
  }, [load])

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (rows ?? []).filter(
      r =>
        (kind === 'all' || r.kind === kind) &&
        (!t || [r.actorName, r.companyName, r.what, r.previewUserName].some(v => (v ?? '').toLowerCase().includes(t))),
    )
  }, [rows, q, kind])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/nimda" className="mb-1 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-white">
            <ArrowLeft className="h-4 w-4" /> Panel superadmina
          </Link>
          <h1 className="text-2xl font-bold text-white">Dziennik superadmina</h1>
          <p className="text-sm text-zinc-400">
            Wejścia administracji do firm (z powodem) i każda zmiana zrobiona przez superadmina, także w „Widoku jako”.
            Wpisów nie da się zmienić ani usunąć.
          </p>
        </div>
        <Button variant="outline" onClick={() => void load()} className="border-zinc-700 bg-zinc-900 text-zinc-300">
          <RefreshCw className="mr-2 h-4 w-4" /> Odśwież
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {[1, 7, 30, 90].map(d => (
          <Button
            key={d}
            size="sm"
            variant={days === d ? 'default' : 'outline'}
            onClick={() => setDays(d)}
            className={days === d ? '' : 'border-zinc-700 bg-zinc-900 text-zinc-300'}
          >
            {d === 1 ? '24 h' : `${d} dni`}
          </Button>
        ))}
        <select
          aria-label="Rodzaj wpisu"
          value={kind}
          onChange={e => setKind(e.target.value as typeof kind)}
          className="h-8 rounded-md border border-zinc-700 bg-zinc-900 px-2 text-sm text-zinc-200"
        >
          <option value="all">Wejścia i zmiany</option>
          <option value="wejscie">Tylko wejścia</option>
          <option value="zmiana">Tylko zmiany</option>
        </select>
        <Input
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder="Szukaj: osoba, firma, ścieżka"
          className="h-8 max-w-xs border-zinc-700 bg-zinc-900 text-zinc-200"
        />
      </div>

      {meta.actionsMissing && (
        <p className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm text-amber-200">
          Zapis zmian zacznie działać po migracji 428 (dziennik superadmina). Na razie widać tylko wejścia do firm.
        </p>
      )}
      {meta.truncated && (
        <p className="text-sm text-amber-300">
          Pokazano najnowsze 1000 wpisów każdego rodzaju – wybierz krótszy okres.
        </p>
      )}
      {error && <p className="text-sm text-red-400">{error}</p>}

      <Card className="border-zinc-800 bg-zinc-900">
        <CardContent className="p-0">
          {!rows ? (
            <div className="flex items-center gap-2 p-4 text-sm text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
            </div>
          ) : !shown.length ? (
            <p className="p-4 text-sm text-zinc-400">Brak wpisów w tym okresie.</p>
          ) : (
            <ul className="divide-y divide-zinc-800">
              {shown.map((r, i) => (
                <li
                  key={`${r.at}-${i}`}
                  className="flex flex-col gap-1 p-3 text-sm sm:flex-row sm:items-start sm:gap-3"
                >
                  <span className="w-28 shrink-0 tabular-nums text-zinc-400">{fmt(r.at)}</span>
                  <Badge
                    variant="outline"
                    className={
                      r.kind === 'zmiana'
                        ? 'w-fit border-amber-500/50 text-amber-300'
                        : 'w-fit border-sky-500/50 text-sky-300'
                    }
                  >
                    {r.kind === 'zmiana' ? 'Zmiana' : 'Wejście'}
                  </Badge>
                  <span className="min-w-0 flex-1">
                    <span className="text-zinc-100">{r.actorName ?? 'Nieznana osoba'}</span>
                    <span className="text-zinc-400"> · {r.companyName ?? 'firma nieustalona'}</span>
                    {r.previewUserName && <span className="text-zinc-400"> · jako {r.previewUserName}</span>}
                    <span className="block break-all text-zinc-300">{r.what}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
