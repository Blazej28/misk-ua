'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  History,
  Loader2,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { AL_AREAS, AL_T } from '@/lib/activity-log/texts'
import { pageHref, rowChanges, rowLabel, type ActivityEntry } from '@/lib/activity-log/core'

interface HistoryData {
  entries: ActivityEntry[]
  nextBefore: number | null
  people: { id: string; name: string }[]
  canClear: boolean
  canRestore?: boolean
}

const fmt = (iso: string) =>
  new Date(iso).toLocaleString(AL_T.dateLocale, {
    timeZone: AL_T.timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

/** Ustawienia → „Historia działań”: kto, kiedy i co zmienił w firmie. Czyści tylko właściciel. */
export default function ActivityHistoryPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [data, setData] = useState<HistoryData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [actor, setActor] = useState('')
  const [q, setQ] = useState('')
  const [action, setAction] = useState('')
  const [area, setArea] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [restoring, setRestoring] = useState<string | null>(null)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [loadingMore, setLoadingMore] = useState(false)
  const [clearDate, setClearDate] = useState('')
  const [clearing, setClearing] = useState(false)

  const params = useCallback(() => {
    const p = new URLSearchParams({ company_id: companyId ?? '' })
    if (actor) p.set('actor', actor)
    if (q.trim()) p.set('q', q.trim())
    if (action) p.set('action', action)
    if (area) p.set('area', area)
    if (from) p.set('from', from)
    if (to) p.set('to', to)
    return p
  }, [companyId, actor, q, action, area, from, to])

  const fetchPage = useCallback(
    async (before?: number | null) => {
      if (!companyId) return null
      const p = params()
      if (before) p.set('before', String(before))
      const r = await fetch(`/api/historia?${p}`)
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || AL_T.error(r.status))
      return j as HistoryData
    },
    [companyId, params],
  )

  useEffect(() => {
    let off = false
    setData(null)
    setError(null)
    const t = setTimeout(() => {
      fetchPage()
        .then(d => !off && d && setData(d))
        .catch(e => !off && setError((e as Error).message))
    }, 250)
    return () => {
      off = true
      clearTimeout(t)
    }
  }, [fetchPage])

  const more = async () => {
    if (!data?.nextBefore) return
    setLoadingMore(true)
    try {
      const d = await fetchPage(data.nextBefore)
      if (d)
        setData({
          ...d,
          entries: [...data.entries, ...d.entries],
          people: [...data.people, ...d.people.filter(p => !data.people.some(x => x.id === p.id))],
        })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoadingMore(false)
    }
  }

  const clear = async () => {
    if (!companyId || !clearDate) return
    if (!window.confirm(AL_T.clearConfirm(clearDate))) return
    setClearing(true)
    try {
      const r = await fetch('/api/historia', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: companyId, before: clearDate }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || AL_T.error(r.status))
      toast.success(AL_T.cleared(j.count ?? 0))
      setData(await fetchPage())
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setClearing(false)
    }
  }

  const name = (id: string) => data?.people.find(p => p.id === id)?.name ?? AL_T.someone

  const restore = async (e: ActivityEntry) => {
    if (!companyId) return
    if (!window.confirm(AL_T.restoreConfirm(e.label, name(e.actor)))) return
    const key = e.ops.join(',')
    setRestoring(key)
    try {
      const r = await fetch('/api/historia', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: companyId, ops: e.ops }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || AL_T.error(r.status))
      toast.success(AL_T.restored(e.label))
      setData(await fetchPage())
    } catch (err) {
      toast.error(`${AL_T.restoreFailed}: ${(err as Error).message}`)
    } finally {
      setRestoring(null)
    }
  }

  const filtered = !!(actor || q.trim() || action || area || from || to)
  const resetFilters = () => {
    setActor('')
    setQ('')
    setAction('')
    setArea('')
    setFrom('')
    setTo('')
  }

  return (
    <div className="flex-1 space-y-4 p-4 md:p-6">
      <div className="flex items-center gap-2">
        <Link href="/settings">
          <Button aria-label="Wstecz" variant="ghost" size="icon">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <History className="h-6 w-6 text-primary" />
        <h1 className="text-2xl font-bold tracking-tight">{AL_T.historyTitle}</h1>
      </div>
      <p className="max-w-3xl text-sm text-muted-foreground">{AL_T.historyIntro}</p>

      <div className="flex flex-wrap gap-2">
        <select
          value={actor}
          onChange={e => setActor(e.target.value)}
          className="h-9 rounded-md border bg-background px-2 text-sm"
          aria-label={AL_T.filterPerson}
        >
          <option value="">
            {AL_T.filterPerson}: {AL_T.filterAll}
          </option>
          {(data?.people ?? []).map(p => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select
          value={action}
          onChange={e => setAction(e.target.value)}
          className="h-9 rounded-md border bg-background px-2 text-sm"
          aria-label={AL_T.filterAction}
        >
          <option value="">
            {AL_T.filterAction}: {AL_T.filterActionAll}
          </option>
          {(['INSERT', 'UPDATE', 'DELETE'] as const).map(a => (
            <option key={a} value={a}>
              {AL_T.actionNames[a]}
            </option>
          ))}
        </select>
        <select
          value={area}
          onChange={e => setArea(e.target.value)}
          className="h-9 rounded-md border bg-background px-2 text-sm"
          aria-label={AL_T.filterArea}
        >
          <option value="">
            {AL_T.filterArea}: {AL_T.filterAreaAll}
          </option>
          {AL_AREAS.map(a => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1 text-sm text-muted-foreground">
          {AL_T.filterFrom}
          <Input type="date" value={from} onChange={e => setFrom(e.target.value)} className="h-9 w-40" />
        </label>
        <label className="flex items-center gap-1 text-sm text-muted-foreground">
          {AL_T.filterTo}
          <Input type="date" value={to} onChange={e => setTo(e.target.value)} className="h-9 w-40" />
        </label>
        <Input
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder={AL_T.filterSearch}
          className="h-9 max-w-xs"
        />
        {filtered && (
          <Button variant="ghost" size="sm" className="h-9" onClick={resetFilters}>
            {AL_T.filterReset}
          </Button>
        )}
        {companyId && (
          <Button variant="outline" size="sm" className="h-9" asChild>
            <a href={`/api/historia?${params()}&format=csv`}>
              <Download className="mr-1 h-3.5 w-3.5" />
              {AL_T.csv}
            </a>
          </Button>
        )}
      </div>

      {error ? (
        <div className="text-sm text-destructive">{error}</div>
      ) : !data ? (
        <Loader2 className="h-5 w-5 animate-spin" />
      ) : !data.entries.length ? (
        <div className="text-sm text-muted-foreground">{AL_T.empty}</div>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2">{AL_T.colWhen}</th>
                <th className="px-3 py-2">{AL_T.colWho}</th>
                <th className="px-3 py-2">{AL_T.colWhat}</th>
              </tr>
            </thead>
            <tbody>
              {data.entries.map(e => {
                const key = e.ops.join(',')
                const isOpen = open.has(key)
                return (
                  <tr key={key} className="border-t align-top">
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-muted-foreground">{fmt(e.at)}</td>
                    <td className="whitespace-nowrap px-3 py-2">{name(e.actor)}</td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        className="flex items-start gap-1 text-left hover:underline"
                        onClick={() =>
                          setOpen(s => (s.has(key) ? new Set([...s].filter(x => x !== key)) : new Set([...s, key])))
                        }
                      >
                        {isOpen ? (
                          <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>
                          {e.label}
                          {e.undone && (
                            <span className="ml-1 text-xs text-muted-foreground">
                              (
                              {e.undoneBy && e.undoneAt
                                ? AL_T.undoneBy(name(e.undoneBy), fmt(e.undoneAt))
                                : AL_T.undoneMarker}
                              )
                            </span>
                          )}
                        </span>
                      </button>
                      {isOpen && (
                        <div className="mt-2 space-y-2 pl-5">
                          <div className="flex flex-wrap items-center gap-2">
                            {pageHref(e.page) ? (
                              <Link
                                href={pageHref(e.page)!}
                                className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                              >
                                <ExternalLink className="h-3 w-3" />
                                {AL_T.openPage}
                              </Link>
                            ) : (
                              e.page && <span className="text-xs text-muted-foreground">{e.page}</span>
                            )}
                            {data.canRestore && !e.undone && e.undoable && (
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-7"
                                title={AL_T.restoreHint}
                                disabled={restoring !== null}
                                onClick={() => void restore(e)}
                              >
                                {restoring === key ? (
                                  <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <RotateCcw className="mr-1 h-3.5 w-3.5" />
                                )}
                                {restoring === key ? AL_T.restoring : AL_T.restore}
                              </Button>
                            )}
                            {data.canRestore && !e.undone && !e.undoable && e.block && (
                              <span className="text-xs text-muted-foreground">
                                {AL_T.notUndoable}: {e.block}
                              </span>
                            )}
                          </div>
                          {e.rows.map(r => {
                            const ch = rowChanges(r)
                            return (
                              <div key={r.id} className="rounded border bg-muted/30 p-2">
                                <div className="text-xs font-medium">{rowLabel(r)}</div>
                                {!!ch.length && (
                                  <table className="mt-1 text-xs">
                                    <tbody>
                                      {ch.slice(0, 40).map(c => (
                                        <tr key={c.field}>
                                          <td className="pr-3 text-muted-foreground">{c.field}</td>
                                          {r.action !== 'INSERT' && (
                                            <td className="pr-3">
                                              <span className="text-muted-foreground">{AL_T.before}: </span>
                                              <span className="line-through decoration-red-500/60">{c.before}</span>
                                            </td>
                                          )}
                                          {r.action !== 'DELETE' && (
                                            <td>
                                              <span className="text-muted-foreground">{AL_T.after}: </span>
                                              <span className="text-emerald-700 dark:text-emerald-400">{c.after}</span>
                                            </td>
                                          )}
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {data.nextBefore && (
            <div className="border-t p-2 text-center">
              <Button variant="outline" size="sm" disabled={loadingMore} onClick={() => void more()}>
                {loadingMore && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
                {AL_T.more}
              </Button>
            </div>
          )}
        </div>
      )}

      {data?.canClear && (
        <Card className="max-w-xl border-destructive/30">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Trash2 className="h-4 w-4" />
              {AL_T.clearTitle}
            </CardTitle>
            <CardDescription>{AL_T.clearHint}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-2">
            <span className="text-sm">{AL_T.clearBefore}</span>
            <Input
              aria-label={AL_T.clearBefore}
              type="date"
              value={clearDate}
              onChange={e => setClearDate(e.target.value)}
              className="h-9 w-44"
            />
            <Button variant="destructive" size="sm" disabled={!clearDate || clearing} onClick={() => void clear()}>
              {clearing && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
              {AL_T.clearTitle}
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
