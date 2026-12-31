'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ArrowLeft, Loader2, RefreshCw } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { ERROR_SOURCE_LABEL, type ErrorSource } from '@/lib/errors/report-core'
import { activityPathLabel } from '@/lib/activity/labels'
import { normalizeActivityPath } from '@/lib/activity/path'
import { CronStatusCard } from '@/components/nimda/cron-status-card'

interface Row {
  id: string
  created_at: string
  user_id: string | null
  user_name: string | null
  company_id: string | null
  company_name: string | null
  path: string | null
  source: ErrorSource
  message: string
  detail: Record<string, string> | null
}

const fmt = (s: string) =>
  new Date(s).toLocaleString(APP_LOCALE, {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

/** Superadmin: błędy, które zobaczyli użytkownicy (czerwone komunikaty, błędy w przeglądarce) – kto, kiedy, firma, ekran. */
export default function UserErrorsPage() {
  const [days, setDays] = useState(7)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')

  const load = useCallback(async () => {
    setError(null)
    setRows(null)
    try {
      const res = await fetch(`/api/nimda/bledy?days=${days}`, { cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.success) throw new Error(json.error || 'Nie udało się pobrać błędów')
      setRows(json.errors)
    } catch (e) {
      setError((e as Error).message)
      setRows([])
    }
  }, [days])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase()
    if (!rows || !t) return rows ?? []
    return rows.filter(r =>
      [r.user_name, r.company_name, r.path, r.message].some(v => (v ?? '').toLowerCase().includes(t)),
    )
  }, [rows, q])

  /** Najczęstsze komunikaty w wybranym okresie. */
  const top = useMemo(() => {
    const m = new Map<string, { message: string; count: number; users: Set<string> }>()
    for (const r of filtered) {
      const x = m.get(r.message) ?? { message: r.message, count: 0, users: new Set<string>() }
      x.count++
      if (r.user_id) x.users.add(r.user_id)
      m.set(r.message, x)
    }
    return [...m.values()].sort((a, b) => b.count - a.count).slice(0, 5)
  }, [filtered])

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 text-zinc-100 md:p-8">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <Link href="/nimda" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-zinc-200">
            <ArrowLeft className="h-4 w-4" /> Panel
          </Link>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-white">
            <AlertTriangle className="h-6 w-6 text-red-400" /> Błędy użytkowników
          </h1>
          <p className="text-sm text-zinc-400">
            Czerwone komunikaty i błędy strony, które zobaczyli użytkownicy: kto, kiedy, w jakiej firmie i na jakim
            ekranie.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {[1, 7, 30].map(d => (
            <Button key={d} size="sm" variant={days === d ? 'default' : 'outline'} onClick={() => setDays(d)}>
              {d === 1 ? 'Dziś i wczoraj' : `${d} dni`}
            </Button>
          ))}
          <Button size="sm" variant="outline" onClick={() => void load()}>
            <RefreshCw className="mr-1 h-4 w-4" /> Odśwież
          </Button>
        </div>
      </div>

      <CronStatusCard />

      <Input
        placeholder="Szukaj: osoba, firma, ekran, treść"
        value={q}
        onChange={e => setQ(e.target.value)}
        className="max-w-md border-zinc-800 bg-zinc-950 text-white"
      />
      {error && <p className="text-sm text-red-400">{error}</p>}

      {top.length > 0 && (
        <Card className="border-zinc-800 bg-zinc-900">
          <CardContent className="space-y-1 p-4">
            <p className="mb-2 text-sm font-medium text-zinc-300">Najczęstsze</p>
            {top.map(t => (
              <div key={t.message} className="flex gap-3 text-sm">
                <span className="w-24 shrink-0 text-zinc-400">
                  {t.count}× · {t.users.size} os.
                </span>
                <span className="text-zinc-200">{t.message}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {!rows ? (
        <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
      ) : filtered.length === 0 ? (
        <p className="text-sm text-zinc-400">Brak błędów w tym okresie.</p>
      ) : (
        <div className="space-y-2">
          {filtered.map(r => (
            <Card key={r.id} className="border-zinc-800 bg-zinc-900">
              <CardContent className="space-y-1 p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2 text-zinc-400">
                  <span className="text-zinc-300">{fmt(r.created_at)}</span>
                  <span>·</span>
                  <span className="text-zinc-200">{r.user_name ?? 'użytkownik'}</span>
                  {r.company_name && (
                    <>
                      <span>·</span>
                      <span>{r.company_name}</span>
                    </>
                  )}
                  {r.path && (
                    <>
                      <span>·</span>
                      <span title={r.path}>{activityPathLabel(normalizeActivityPath(r.path) ?? r.path)}</span>
                    </>
                  )}
                  <Badge variant="outline" className="border-zinc-700 text-zinc-400">
                    {ERROR_SOURCE_LABEL[r.source] ?? r.source}
                  </Badge>
                </div>
                <p className="text-red-300">{r.message}</p>
                {r.detail &&
                  Object.entries(r.detail).map(([k, v]) => (
                    <p key={k} className="break-all text-xs text-zinc-400">
                      {k}: {v}
                    </p>
                  ))}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
