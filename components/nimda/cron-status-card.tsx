'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { Clock, Loader2 } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { CRON_STATE_LABEL, PARTIAL_PREFIX, cronState, type CronHeartbeat } from '@/lib/cron/heartbeat-core'

const fmt = (s: string | null) =>
  s
    ? new Date(s).toLocaleString(APP_LOCALE, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '—'

/** Superadmin: ostatni przebieg każdego zadania automatycznego (cron) i ostatni błąd. */
export function CronStatusCard() {
  const [jobs, setJobs] = useState<CronHeartbeat[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/nimda/crony', { cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.success) throw new Error(json.error || 'Nie udało się pobrać zadań automatycznych')
      setJobs(json.jobs)
    } catch (e) {
      setError((e as Error).message)
      setJobs([])
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const problems = (jobs ?? []).filter(j => ['error', 'interrupted'].includes(cronState(j))).length

  return (
    <Card className="border-zinc-800 bg-zinc-900">
      <CardContent className="space-y-2 p-4">
        <p className="flex items-center gap-2 text-sm font-medium text-zinc-300">
          <Clock className="h-4 w-4" /> Zadania automatyczne (crony)
          {jobs && jobs.length > 0 && (
            <span className={problems ? 'text-red-400' : 'text-emerald-400'}>
              {problems ? `· ${problems} z błędem` : '· wszystkie OK'}
            </span>
          )}
        </p>
        {error && <p className="text-sm text-red-400">{error}</p>}
        {!jobs ? (
          <Loader2 className="h-4 w-4 animate-spin text-zinc-400" />
        ) : jobs.length === 0 ? (
          !error && <p className="text-sm text-zinc-400">Brak zapisanych przebiegów.</p>
        ) : (
          <div className="space-y-1 text-sm">
            {jobs.map(j => {
              const st = cronState(j)
              const bad = st === 'error' || st === 'interrupted'
              return (
                <div key={j.job} className="flex flex-wrap items-center gap-2">
                  <span className="w-48 shrink-0 font-mono text-zinc-200">{j.job}</span>
                  <Badge
                    variant="outline"
                    className={bad ? 'border-red-700 text-red-300' : 'border-zinc-700 text-zinc-400'}
                  >
                    {CRON_STATE_LABEL[st]}
                  </Badge>
                  <span className="text-zinc-400">
                    ostatni przebieg {fmt(j.last_started_at)}
                    {j.last_duration_ms != null && st !== 'running'
                      ? ` · ${Math.round(j.last_duration_ms / 1000)} s`
                      : ''}
                    {' · ostatnio OK '}
                    {fmt(j.last_ok_at)}
                  </span>
                  {j.last_error && bad && (
                    <span className="w-full break-all pl-2 text-xs text-red-300">{j.last_error}</span>
                  )}
                  {j.last_error && !bad && (
                    <span className="w-full break-all pl-2 text-xs text-zinc-400">
                      {j.last_error.startsWith(PARTIAL_PREFIX) ? 'niedokończone' : 'ostatni błąd'}{' '}
                      {fmt(j.last_error_at)}: {j.last_error}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
