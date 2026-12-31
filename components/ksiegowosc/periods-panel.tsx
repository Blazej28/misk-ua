'use client'

import { APP_LOCALE } from '@/lib/country'
import { Fragment, useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Loader2,
  Lock,
  LockOpen,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { CheckResult } from '@/lib/gl/checks'
import type { TurnoverRow } from '@/lib/gl/ledger'

const MONTHS = [
  'Styczeń',
  'Luty',
  'Marzec',
  'Kwiecień',
  'Maj',
  'Czerwiec',
  'Lipiec',
  'Sierpień',
  'Wrzesień',
  'Październik',
  'Listopad',
  'Grudzień',
]
const pln = (v: number) =>
  v ? v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''
const monthName = (p: string) => `${MONTHS[Number(p.slice(5, 7)) - 1]?.toLowerCase()} ${p.slice(0, 4)}`

interface MonthRow {
  period: string
  status: 'open' | 'closed'
  posted: number
  buffer: number
  closed_at?: string | null
  closed_by_name?: string | null
  reopen_reason?: string | null
  reopened_at?: string | null
}
interface Snapshot {
  period: string
  rows: TurnoverRow[]
  totals: Record<string, number | string | null>
  checks: CheckResult[]
  created_at: string
}

const LEVEL: Record<CheckResult['level'], { icon: typeof CheckCircle2; cls: string; label: string }> = {
  error: { icon: XCircle, cls: 'text-destructive', label: 'Błąd: blokuje zamknięcie' },
  warning: { icon: AlertTriangle, cls: 'text-amber-700 dark:text-amber-400', label: 'Ostrzeżenie: wymaga komentarza' },
  ok: { icon: CheckCircle2, cls: 'text-emerald-700 dark:text-emerald-400', label: 'W porządku' },
  info: { icon: Info, cls: 'text-sky-700 dark:text-sky-400', label: 'Informacja' },
}

export function CheckList({
  checks,
  acks,
  setAck,
}: {
  checks: CheckResult[]
  acks?: Record<string, string>
  setAck?: (code: string, v: string) => void
}) {
  const order = { error: 0, warning: 1, info: 2, ok: 3 }
  return (
    <ul className="space-y-2 text-sm">
      {[...checks]
        .sort((a, b) => order[a.level] - order[b.level])
        .map(c => {
          const L = LEVEL[c.level]
          return (
            <li key={c.code} className="rounded-md border p-2">
              <div className="flex items-start gap-2">
                <L.icon className={`mt-0.5 h-4 w-4 shrink-0 ${L.cls}`} aria-label={L.label} />
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{c.title}</div>
                  {c.detail && <div className="text-xs text-muted-foreground">{c.detail}</div>}
                  {!!c.refs?.length && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {c.refs.slice(0, 20).map(r => (
                        <Badge key={r} variant="outline" className="text-[10px]">
                          {r}
                        </Badge>
                      ))}
                      {c.refs.length > 20 && (
                        <span className="text-xs text-muted-foreground">i {c.refs.length - 20} więcej</span>
                      )}
                    </div>
                  )}
                  {c.level === 'warning' && setAck && (
                    <Textarea
                      rows={1}
                      className="mt-2 text-xs"
                      placeholder="Wyjaśnienie (np. wyciąg bankowy wpłynie po zamknięciu, różnica uzgodniona z zarządem)"
                      value={acks?.[c.code] ?? ''}
                      onChange={e => setAck(c.code, e.target.value)}
                    />
                  )}
                </div>
              </div>
            </li>
          )
        })}
    </ul>
  )
}

/** Zakładka „Zamknięcie miesięcy”: status 12 miesięcy, kontrole poprawności, zamknięcie z zamrożonym zestawieniem, otwarcie przez główną księgową. */
export function PeriodsPanel({
  companyId,
  year,
  onChanged,
}: {
  companyId: string
  year: number
  onChanged?: () => void
}) {
  const [months, setMonths] = useState<MonthRow[] | null>(null)
  const [ready, setReady] = useState(true)
  const [canEdit, setCanEdit] = useState(false)
  const [canReopen, setCanReopen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [check, setCheck] = useState<{
    period: string
    checks: CheckResult[] | null
    acks: Record<string, string>
  } | null>(null)
  const [reopen, setReopen] = useState<{ period: string; reason: string } | null>(null)
  const [snap, setSnap] = useState<{ period: string; data: Snapshot | null | undefined } | null>(null)

  const api = useCallback(
    async (q: string) => {
      const res = await fetch(`/api/ksiegowosc?company_id=${companyId}&year=${year}${q}`, { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się wczytać')
      return json
    },
    [companyId, year],
  )

  const load = useCallback(async () => {
    setMonths(null)
    try {
      const j = await api('&view=periods')
      setReady(j.periodsReady !== false)
      setCanEdit(!!j.canEdit)
      setCanReopen(!!j.canReopen)
      setMonths(j.months ?? [])
    } catch (e) {
      toast.error((e as Error).message)
      setMonths([])
    }
  }, [api])
  useEffect(() => {
    load()
  }, [load])

  const runCheck = async (period: string) => {
    setCheck({ period, checks: null, acks: {} })
    try {
      const j = await api(`&view=checks&month=${Number(period.slice(5, 7))}`)
      setCheck({ period, checks: j.checks ?? [], acks: {} })
    } catch (e) {
      toast.error((e as Error).message)
      setCheck(null)
    }
  }

  const act = async (action: string, payload: Record<string, unknown>, okMsg: string) => {
    setBusy(action)
    try {
      const res = await fetch('/api/ksiegowosc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: companyId, action, ...payload }),
      })
      const json = await res.json()
      if (!res.ok) {
        if (json.checks && check) setCheck({ ...check, checks: json.checks })
        throw new Error(json.error || 'Nie udało się')
      }
      toast.success(okMsg)
      await load()
      onChanged?.()
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(null)
    }
  }

  const showSnap = async (period: string) => {
    setSnap({ period, data: undefined })
    try {
      const j = await api(`&view=snapshot&month=${Number(period.slice(5, 7))}`)
      setSnap({ period, data: j.snapshot ?? null })
    } catch (e) {
      toast.error((e as Error).message)
      setSnap(null)
    }
  }

  const errors = check?.checks?.filter(c => c.level === 'error') ?? []
  const warns = check?.checks?.filter(c => c.level === 'warning') ?? []
  const missingAcks = warns.filter(w => (check?.acks[w.code] ?? '').trim().length < 3)

  if (!ready)
    return (
      <Card className="border-amber-500/40">
        <CardContent className="flex gap-2 p-4 text-sm">
          <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400" /> Zamykanie miesięcy zacznie działać po
          uruchomieniu skryptu SQL 187-ksiegi-okresy-kontrole.sql.
        </CardContent>
      </Card>
    )

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4 text-primary" /> Zamknięcie miesięcy {year}
          </CardTitle>
          <CardDescription>
            Przed zamknięciem system sprawdza bufor, bilansowanie, numerację, ciągłość zapisów, bank, kasę, rozrachunki,
            różnice z KSeF i amortyzację. Błędy blokują zamknięcie, ostrzeżenia trzeba opisać. Zamknięcie zapisuje
            niezmienne zestawienie obrotów i sald. W zamkniętym miesiącu nie można księgować. Otworzyć go może tylko
            główna księgowa, podając powód.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <Table className="text-sm">
            <TableHeader>
              <TableRow>
                <TableHead>Miesiąc</TableHead>
                <TableHead className="text-right">Zaksięgowane</TableHead>
                <TableHead className="text-right">W buforze</TableHead>
                <TableHead>Status</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {!months && (
                <TableRow>
                  <TableCell colSpan={5} className="py-6 text-center">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                  </TableCell>
                </TableRow>
              )}
              {months?.map(m => (
                <TableRow key={m.period}>
                  <TableCell className="font-medium capitalize">{monthName(m.period)}</TableCell>
                  <TableCell className="text-right tabular-nums">{m.posted || ''}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {m.buffer ? <span className="text-amber-700 dark:text-amber-400">{m.buffer}</span> : ''}
                  </TableCell>
                  <TableCell>
                    {m.status === 'closed' ? (
                      <div>
                        <Badge>
                          <Lock className="mr-1 h-3 w-3" /> Zamknięty
                        </Badge>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {m.closed_at && new Date(m.closed_at).toLocaleString(APP_LOCALE)}
                          {m.closed_by_name && ` · ${m.closed_by_name}`}
                        </div>
                      </div>
                    ) : (
                      <div>
                        <Badge variant="outline">Otwarty</Badge>
                        {m.reopen_reason && (
                          <div className="mt-0.5 text-xs text-muted-foreground">
                            Otwarty ponownie: {m.reopen_reason}
                          </div>
                        )}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    {m.status === 'closed' ? (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => showSnap(m.period)}>
                          Zestawienie z zamknięcia
                        </Button>
                        {canReopen && (
                          <Button size="sm" variant="ghost" onClick={() => setReopen({ period: m.period, reason: '' })}>
                            <LockOpen className="mr-1 h-3.5 w-3.5" /> Otwórz miesiąc
                          </Button>
                        )}
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant={m.posted || m.buffer ? 'outline' : 'ghost'}
                        onClick={() => runCheck(m.period)}
                      >
                        {canEdit ? 'Sprawdź i zamknij' : 'Sprawdź'}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <div className="flex justify-end">
        <Button size="sm" variant="ghost" onClick={load}>
          <RefreshCw className="mr-2 h-4 w-4" /> Odśwież
        </Button>
      </div>

      <Dialog open={!!check} onOpenChange={o => !o && setCheck(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="capitalize">Kontrola: {check && monthName(check.period)}</DialogTitle>
            <DialogDescription>
              {check?.checks == null
                ? 'Sprawdzam księgi…'
                : errors.length
                  ? `Błędy do poprawienia: ${errors.length}. Miesiąca nie można zamknąć, dopóki ich nie usuniesz.`
                  : warns.length
                    ? `Brak błędów. Ostrzeżenia: ${warns.length}. Opisz każde, aby zamknąć miesiąc.`
                    : 'Wszystkie kontrole przeszły. Możesz zamknąć miesiąc.'}
            </DialogDescription>
          </DialogHeader>
          {check?.checks == null ? (
            <div className="flex justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : (
            <CheckList
              checks={check.checks}
              acks={check.acks}
              setAck={
                canEdit ? (code, v) => setCheck(c => (c ? { ...c, acks: { ...c.acks, [code]: v } } : c)) : undefined
              }
            />
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => check && runCheck(check.period)} disabled={!check?.checks}>
              <RefreshCw className="mr-2 h-4 w-4" /> Sprawdź ponownie
            </Button>
            {canEdit && (
              <Button
                disabled={!!busy || !check?.checks || errors.length > 0 || missingAcks.length > 0}
                title={missingAcks.length ? 'Opisz każde ostrzeżenie (min. 3 znaki)' : undefined}
                onClick={async () => {
                  if (
                    check &&
                    confirm(`Zamknąć ${monthName(check.period)}? Nie będzie można księgować w tym miesiącu.`) &&
                    (await act(
                      'close_month',
                      { month: check.period, acknowledged: check.acks },
                      'Miesiąc zamknięty, zestawienie zapisane',
                    ))
                  )
                    setCheck(null)
                }}
              >
                {busy === 'close_month' ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Lock className="mr-2 h-4 w-4" />
                )}{' '}
                Zamknij miesiąc
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!reopen} onOpenChange={o => !o && setReopen(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="capitalize">Otworzyć {reopen && monthName(reopen.period)}?</DialogTitle>
            <DialogDescription>
              Po otwarciu można znów księgować w tym miesiącu. Zestawienie z zamknięcia zostaje w archiwum. Powód i
              osoba trafiają do historii zmian.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label className="text-xs">Powód otwarcia</Label>
            <Textarea
              aria-label="Powód otwarcia"
              rows={3}
              value={reopen?.reason ?? ''}
              onChange={e => reopen && setReopen({ ...reopen, reason: e.target.value })}
              placeholder="np. faktura korygująca otrzymana po zamknięciu"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReopen(null)}>
              Anuluj
            </Button>
            <Button
              disabled={!!busy || (reopen?.reason ?? '').trim().length < 5}
              onClick={async () => {
                if (
                  reopen &&
                  (await act('reopen_month', { month: reopen.period, reason: reopen.reason }, 'Miesiąc otwarty'))
                )
                  setReopen(null)
              }}
            >
              Otwórz miesiąc
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!snap} onOpenChange={o => !o && setSnap(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle className="capitalize">Zestawienie z zamknięcia: {snap && monthName(snap.period)}</DialogTitle>
            <DialogDescription>
              {snap?.data
                ? `Zapisane ${new Date(snap.data.created_at).toLocaleString(APP_LOCALE)}. Tego zestawienia nie można zmienić.`
                : 'Zestawienie obrotów i sald zamrożone w chwili zamknięcia.'}
            </DialogDescription>
          </DialogHeader>
          {snap?.data === undefined ? (
            <div className="flex justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : !snap?.data ? (
            <p className="text-sm text-muted-foreground">Brak zapisanego zestawienia.</p>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-2 text-xs sm:grid-cols-3">
                <div>
                  Dowodów w miesiącu: <b>{String(snap.data.totals.entries ?? 0)}</b>
                </div>
                <div>
                  Ostatnia pozycja dziennika: <b>{String(snap.data.totals.lastEntryNo ?? '—')}</b>
                </div>
                <div className="truncate" title={String(snap.data.totals.lastHash ?? '')}>
                  Suma kontrolna: <b className="font-mono">{String(snap.data.totals.lastHash ?? '—').slice(0, 16)}</b>
                </div>
              </div>
              <Table className="text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead>Konto</TableHead>
                    <TableHead>Nazwa</TableHead>
                    <TableHead className="text-right">Obroty mies. Wn</TableHead>
                    <TableHead className="text-right">Obroty mies. Ma</TableHead>
                    <TableHead className="text-right">Narastająco Wn</TableHead>
                    <TableHead className="text-right">Narastająco Ma</TableHead>
                    <TableHead className="text-right">Saldo Wn</TableHead>
                    <TableHead className="text-right">Saldo Ma</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {snap.data.rows.map(r => (
                    <TableRow key={r.number}>
                      <TableCell className="font-medium">{r.number}</TableCell>
                      <TableCell>{r.name}</TableCell>
                      {(['periodWn', 'periodMa', 'cumWn', 'cumMa', 'saldoWn', 'saldoMa'] as const).map(k => (
                        <TableCell key={k} className="text-right tabular-nums">
                          {pln(r[k])}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow className="font-semibold">
                    <TableCell colSpan={2}>Razem</TableCell>
                    {(['periodWn', 'periodMa', 'cumWn', 'cumMa', 'saldoWn', 'saldoMa'] as const).map(k => (
                      <TableCell key={k} className="text-right tabular-nums">
                        {pln(Number(snap.data!.totals[k] ?? 0))}
                      </TableCell>
                    ))}
                  </TableRow>
                </TableFooter>
              </Table>
              {!!snap.data.checks?.length && (
                <Fragment>
                  <div className="text-sm font-medium">Wynik kontroli przy zamknięciu</div>
                  <CheckList checks={snap.data.checks} />
                </Fragment>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
