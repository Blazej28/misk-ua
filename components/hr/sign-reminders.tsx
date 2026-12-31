'use client'

import { useCallback, useEffect, useState } from 'react'
import { BellRing, History, Loader2, PenLine } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/http/client'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { RT, SR } from '@/lib/hr/contracts/register-texts'

interface WorkerRow {
  id: string
  name: string
  status: string | null
  since: string | null
  last: string | null
  next: string | null
  count: number
  canRemind: boolean
}
interface HistoryRow {
  id: string
  worker_id: string
  kind: string
  sent_at: string
  sent_by_name: string | null
  channels: { bell?: boolean; email?: number; whatsapp?: number; queued?: number } | null
  worker: { first_name: string; last_name: string } | null
}
interface Overview {
  count: number
  last: string | null
  next: string | null
  workers: WorkerRow[]
  history: HistoryRow[]
  missingTable?: boolean
}

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(RT.locale) : SR.never)
const dayTime = (iso: string) => new Date(iso).toLocaleString(RT.locale, { dateStyle: 'short', timeStyle: 'short' })

/**
 * Karta „Brakujące podpisane umowy” (Kadry → Umowy): ile umów czeka na podpis lub skan, kiedy wyszło ostatnie
 * przypomnienie i kiedy przyjdzie następne (co 7 dni), „Przypomnij teraz” i historia przypomnień.
 */
export function SignReminders({
  companyId,
  reloadKey,
  onlyPending,
  onTogglePending,
}: {
  companyId: string
  reloadKey?: number
  onlyPending: boolean
  onTogglePending: () => void
}) {
  const [data, setData] = useState<Overview | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<{ ids: string[] | null; n: number } | null>(null)
  const [historyFor, setHistoryFor] = useState<string | 'all' | null>(null)

  const load = useCallback(async () => {
    try {
      setData(await api<Overview>(`/api/hr/contracts/sign-reminders?companyId=${encodeURIComponent(companyId)}`))
    } catch {
      setData(null)
    }
  }, [companyId])

  useEffect(() => {
    void load()
  }, [load, reloadKey])

  if (!data || data.count === 0) return null

  const send = async (ids: string[] | null) => {
    setBusy(ids?.[0] ?? 'all')
    try {
      const r = await api<{ workers: number; tooSoon: boolean }>('/api/hr/contracts/sign-reminders', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, ...(ids ? { worker_ids: ids } : {}) }),
      })
      if (r.workers) toast.success(SR.sent(r.workers))
      else toast.info(r.tooSoon ? SR.tooSoon : SR.nothingSent)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
      setConfirm(null)
    }
  }

  const history = historyFor === 'all' ? data.history : data.history.filter(h => h.worker_id === historyFor)

  return (
    <Card className="border-amber-300 dark:border-amber-900">
      <CardContent className="space-y-3 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <PenLine className="mt-0.5 h-5 w-5 text-amber-700 dark:text-amber-400" />
            <div className="text-sm">
              <p className="font-medium">{SR.cardTitle(data.count)}</p>
              <p className="text-muted-foreground">
                {SR.lastReminder}: {day(data.last)} · {SR.nextReminder}: {data.next ? day(data.next) : '—'}
              </p>
              <p className="mt-1 max-w-3xl text-xs text-muted-foreground">{SR.cardHelp}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setHistoryFor('all')}>
              <History className="mr-1.5 h-4 w-4" />
              {SR.history}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!!busy || !data.workers.some(w => w.canRemind)}
              onClick={() => setConfirm({ ids: null, n: data.workers.filter(w => w.canRemind).length })}
            >
              {busy === 'all' ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <BellRing className="mr-1.5 h-4 w-4" />
              )}
              {SR.remindAll}
            </Button>
            <Button variant={onlyPending ? 'default' : 'outline'} size="sm" onClick={onTogglePending}>
              {onlyPending ? SR.showAll : SR.showPending}
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{SR.colPerson}</TableHead>
                <TableHead>{SR.colState}</TableHead>
                <TableHead>{SR.colSince}</TableHead>
                <TableHead>{SR.colLast}</TableHead>
                <TableHead>{SR.colNext}</TableHead>
                <TableHead className="text-right">{SR.colCount}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.workers.map(w => (
                <TableRow key={w.id}>
                  <TableCell className="font-medium">{w.name}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{w.status === 'signed' ? SR.stateSigned : SR.stateToSign}</Badge>
                  </TableCell>
                  <TableCell>{day(w.since)}</TableCell>
                  <TableCell>{day(w.last)}</TableCell>
                  <TableCell>{w.next ? day(w.next) : '—'}</TableCell>
                  <TableCell className="text-right">
                    <button
                      type="button"
                      className="underline-offset-2 hover:underline"
                      onClick={() => setHistoryFor(w.id)}
                    >
                      {w.count}
                    </button>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={!!busy || !w.canRemind}
                      title={w.canRemind ? undefined : SR.tooSoon}
                      onClick={() => setConfirm({ ids: [w.id], n: 1 })}
                    >
                      {busy === w.id ? (
                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                      ) : (
                        <BellRing className="mr-1.5 h-4 w-4" />
                      )}
                      {SR.remindNow}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>

      <Dialog open={!!confirm} onOpenChange={o => !o && setConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{SR.remindNow}</DialogTitle>
            <DialogDescription>{confirm ? SR.remindConfirm(confirm.n) : ''}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)}>
              {RT.cancel}
            </Button>
            <Button disabled={!!busy} onClick={() => confirm && send(confirm.ids)}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              {SR.remindNow}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!historyFor} onOpenChange={o => !o && setHistoryFor(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{SR.history}</DialogTitle>
          </DialogHeader>
          {history.length === 0 ? (
            <p className="text-sm text-muted-foreground">{SR.historyEmpty}</p>
          ) : (
            <div className="max-h-[60vh] overflow-y-auto">
              <Table>
                <TableBody>
                  {history.map(h => (
                    <TableRow key={h.id}>
                      <TableCell className="whitespace-nowrap">{dayTime(h.sent_at)}</TableCell>
                      <TableCell>{h.worker ? `${h.worker.first_name} ${h.worker.last_name}` : ''}</TableCell>
                      <TableCell>
                        {SR.kind[h.kind] ?? h.kind}
                        {h.sent_by_name ? (
                          <span className="block text-xs text-muted-foreground">{SR.by(h.sent_by_name)}</span>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {h.kind === 'auto' || h.kind === 'manual' ? SR.channels(h.channels ?? {}) : ''}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  )
}
