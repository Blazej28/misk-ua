'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, CheckCircle2, Copy, ListOrdered, Loader2, RotateCw, SearchX } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api } from '@/lib/http/client'
import { useApp } from '@/lib/context'
import type { CheckEntry, CheckResult } from '@/lib/invoicing/numbering-check'
import { NC_LOCALE, NC_T as T } from '@/lib/invoicing/numbering-check-texts'

interface Payload {
  result: CheckResult
  last: { checked_at: string; trigger: string } | null
  dismissed?: Array<{ item_key: string; note: string | null; created_at: string }>
}

const fmtDate = (d: string) => new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString(NC_LOCALE)
const fmtDateTime = (d: string) =>
  new Date(d).toLocaleString(NC_LOCALE, {
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

const hrefOf = (e: CheckEntry) =>
  e.source === 'ksef'
    ? `/ksef/${e.id}`
    : e.source === 'import'
      ? `/invoices?tab=archive&q=${encodeURIComponent(e.number)}`
      : e.source === 'file'
        ? '/all-documents'
        : `/invoices/sales/${e.id}`

/** Faktury → Sprzedaż → Kontrola numeracji: luki w numeracji, duplikaty i możliwe duplikaty. */
export default function NumberingCheckPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [data, setData] = useState<Payload | null>(null)
  const [loading, setLoading] = useState(false)
  const [running, setRunning] = useState(false)
  const [explaining, setExplaining] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [showDismissed, setShowDismissed] = useState(false)

  const load = useCallback(async () => {
    if (!companyId) return
    setLoading(true)
    try {
      setData(await api<Payload>(`/api/invoicing/numbering-check?company_id=${encodeURIComponent(companyId)}`))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [companyId])
  useEffect(() => {
    void load()
  }, [load])

  const runNow = async () => {
    if (!companyId) return
    setRunning(true)
    try {
      await api('/api/invoicing/numbering-check', { method: 'POST', body: JSON.stringify({ company_id: companyId }) })
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setRunning(false)
    }
  }

  const dismiss = async (key: string, dismissed: boolean) => {
    if (!companyId) return
    try {
      await api('/api/invoicing/numbering-check', {
        method: 'PATCH',
        body: JSON.stringify({ company_id: companyId, key, dismissed, note: dismissed ? note : null }),
      })
      setExplaining(null)
      setNote('')
      // Zapis kontroli, żeby karta na liście faktur pokazywała aktualne liczby
      await api('/api/invoicing/numbering-check', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId }),
      }).catch(() => null)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const explainBox = (key: string) =>
    explaining === key ? (
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Input
          className="h-8 max-w-sm"
          placeholder={T.explainNote}
          value={note}
          onChange={e => setNote(e.target.value)}
          autoFocus
        />
        <Button size="sm" onClick={() => dismiss(key, true)}>
          {T.explainSave}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setExplaining(null)}>
          {T.cancel}
        </Button>
      </div>
    ) : (
      <Button size="sm" variant="outline" onClick={() => setExplaining(key)}>
        <CheckCircle2 className="mr-1 h-4 w-4" /> {T.explain}
      </Button>
    )

  const entries = (list: CheckEntry[]) => (
    <ul className="space-y-1">
      {list.map(e => (
        <li key={`${e.source}-${e.id}`} className="flex flex-wrap items-center gap-2 text-sm">
          <Badge variant="outline">{T.sourceShort[e.source]}</Badge>
          <Link href={hrefOf(e)} className="font-medium underline-offset-2 hover:underline">
            {e.number}
          </Link>
          <span className="text-muted-foreground">
            {fmtDate(e.issue_date)} · {T.amount(e.gross, e.currency)}
            {e.buyer ? ` · ${e.buyer}` : ''}
          </span>
        </li>
      ))}
    </ul>
  )

  const r = data?.result
  const issues = r ? r.gaps.length + r.duplicates.length + r.possible.length : 0

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 pt-2 pb-8 sm:px-6 lg:px-8">
      <div className="space-y-2">
        <Button variant="ghost" size="sm" asChild className="-ml-2">
          <Link href="/invoices?tab=sales">
            <ArrowLeft className="mr-1 h-4 w-4" /> {T.back}
          </Link>
        </Button>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold">
              <ListOrdered className="h-6 w-6" /> {T.title}
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{T.subtitle}</p>
          </div>
          <Button onClick={runNow} disabled={!companyId || running}>
            {running ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RotateCw className="mr-2 h-4 w-4" />}
            {running ? T.checking : T.checkNow}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {T.lastCheck}:{' '}
          {data?.last
            ? `${fmtDateTime(data.last.checked_at)} (${T.triggers[data.last.trigger] ?? data.last.trigger})`
            : T.never}
          {r ? ` · ${T.window(fmtDate(r.window_from))} · ${T.invoicesChecked(r.invoices)}` : ''}
        </p>
      </div>

      {loading && !r && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> {T.checking}
        </div>
      )}

      {r && (
        <>
          <div className="flex flex-wrap gap-2 text-xs">
            {(Object.keys(r.sources) as Array<keyof typeof r.sources>)
              .filter(k => r.sources[k] > 0)
              .map(k => (
                <Badge key={k} variant="secondary">
                  {r.sources[k]} {T.sources[k]}
                </Badge>
              ))}
          </div>

          {issues === 0 && (
            <Card>
              <CardContent className="flex items-center gap-2 py-6 text-green-700 dark:text-green-400">
                <CheckCircle2 className="h-5 w-5" /> {T.allGood}
              </CardContent>
            </Card>
          )}

          {r.gaps.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <SearchX className="h-5 w-5 text-amber-700 dark:text-amber-400" /> {T.gapsTitle}
                </CardTitle>
                <CardDescription>{T.gapsHelp}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {r.gaps.map(g => (
                  <div key={g.key} className="rounded-md border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-medium">
                          {g.count === 1 ? g.from : `${g.from} – ${g.to}`}{' '}
                          <span className="text-sm font-normal text-muted-foreground">({T.gapCount(g.count)})</span>
                        </p>
                        <p className="text-xs text-muted-foreground">{T.gapBetween(g.after, g.before)}</p>
                        {g.count > 1 && g.count <= 30 && <p className="mt-1 text-xs">{g.numbers.join(', ')}</p>}
                      </div>
                      {explaining !== g.key && explainBox(g.key)}
                    </div>
                    {explaining === g.key && explainBox(g.key)}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {r.duplicates.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Copy className="h-5 w-5 text-red-600" /> {T.dupTitle}
                </CardTitle>
                <CardDescription>{T.dupHelp}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {r.duplicates.map(d => (
                  <div key={d.key} className="rounded-md border p-3">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium">
                        {d.number}{' '}
                        <span className="text-sm font-normal text-muted-foreground">
                          · {d.kind === 'same' ? T.dupSame : T.dupDifferent}
                        </span>
                      </p>
                      {explaining !== d.key && explainBox(d.key)}
                    </div>
                    {entries(d.entries)}
                    {explaining === d.key && explainBox(d.key)}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {r.possible.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Copy className="h-5 w-5 text-amber-700 dark:text-amber-400" /> {T.possibleTitle}
                </CardTitle>
                <CardDescription>{T.possibleHelp}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {r.possible.map(p => (
                  <div key={p.key} className="rounded-md border p-3">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium">
                        {p.buyer}{' '}
                        <span className="text-sm font-normal text-muted-foreground">
                          · {fmtDate(p.issue_date)} · {T.amount(p.gross, p.entries[0]?.currency ?? null)}
                        </span>
                      </p>
                      {explaining !== p.key && explainBox(p.key)}
                    </div>
                    {entries(p.entries)}
                    {explaining === p.key && explainBox(p.key)}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {r.series.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">{T.series}</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{T.series}</TableHead>
                      <TableHead />
                      <TableHead className="text-right" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {r.series.map(s => (
                      <TableRow key={s.pattern}>
                        <TableCell className="font-mono text-xs">{s.pattern}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{T.reset[s.reset] ?? s.reset}</TableCell>
                        <TableCell className="text-right text-sm">
                          {s.count} · {s.last_number}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}

          {(data?.dismissed?.length ?? 0) > 0 && (
            <div className="space-y-2">
              <Button variant="link" className="h-auto p-0 text-sm" onClick={() => setShowDismissed(v => !v)}>
                {T.showDismissed} ({T.dismissedCount(data!.dismissed!.length)})
              </Button>
              {showDismissed && (
                <ul className="space-y-1 text-sm">
                  {data!.dismissed!.map(d => (
                    <li key={d.item_key} className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs">
                        {d.item_key
                          .split('|')
                          .slice(1)
                          .filter((v, i, a) => a.indexOf(v) === i)
                          .join(' – ')}
                      </span>
                      {d.note && <span className="text-muted-foreground">· {d.note}</span>}
                      <Button size="sm" variant="ghost" onClick={() => dismiss(d.item_key, false)}>
                        {T.restore}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
