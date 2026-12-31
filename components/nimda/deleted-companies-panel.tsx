'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, ArchiveRestore, CalendarClock, History, Loader2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

interface DeletedCompany {
  id: string
  name: string
  nip: string | null
  city: string | null
  deleted_at: string
  deleted_reason: string | null
  retain_until: string | null
  deleted_by_user: { id: string; name: string; email: string } | null
  deleted_by_role: string | null
  members: number
  sales_invoices: number
  ksef_invoices: number
}

interface CompanyEvent {
  id: string
  company_name: string | null
  company_nip: string | null
  action: 'deleted' | 'restored' | 'retention_set' | 'purged'
  /** Pliki trwale usuniętej firmy: czekają na usunięcie albo próby się skończyły */
  files?: 'pending' | 'stuck' | null
  actor_name: string | null
  details: Record<string, unknown>
  created_at: string
}

const ACTION_LABEL: Record<CompanyEvent['action'], string> = {
  deleted: 'Usunięto z listy',
  restored: 'Przywrócono',
  retention_set: 'Zmieniono termin przechowywania',
  purged: 'Usunięto trwale',
}

const REMOVER_ROLE: Record<string, string> = {
  company_owner: 'właściciel',
  company_admin: 'administrator',
  super_admin: 'superadmin',
}

const fmtDate = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleDateString(APP_LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—'
const fmtDateTime = (s: string) =>
  new Date(s).toLocaleString(APP_LOCALE, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

function daysLeft(retainUntil: string | null): number | null {
  if (!retainUntil) return null
  return Math.ceil((new Date(retainUntil).getTime() - Date.now()) / 86400000)
}

export function DeletedCompaniesPanel({ onChanged }: { onChanged?: (count: number) => void }) {
  const [companies, setCompanies] = useState<DeletedCompany[]>([])
  const [events, setEvents] = useState<CompanyEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [retention, setRetention] = useState<{ company: DeletedCompany; date: string } | null>(null)
  const [purgeEnabled, setPurgeEnabled] = useState(false)
  const [purge, setPurge] = useState<{ company: DeletedCompany; typed: string; reason?: string } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/nimda/deleted-companies', { cache: 'no-store' })
      const data = await res.json()
      if (!res.ok || !data.success) throw new Error(data.error || 'Błąd pobierania')
      setCompanies(data.companies)
      setEvents(data.events)
      setPurgeEnabled(data.purgeEnabled === true)
      onChanged?.(data.companies.length)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Błąd pobierania')
    } finally {
      setLoading(false)
    }
  }, [onChanged])

  useEffect(() => {
    load()
  }, [load])

  const post = async (payload: Record<string, unknown>, okMsg: string) => {
    setBusy(String(payload.companyId))
    try {
      const res = await fetch('/api/nimda/deleted-companies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok || !data.success) throw new Error(data.error || 'Nie udało się')
      if (data.filesPending) toast.warning(`${okMsg}. Pliki usuną się automatycznie w ciągu kilku godzin.`)
      else toast.success(okMsg)
      await load()
      return true
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się')
      return false
    } finally {
      setBusy(null)
    }
  }

  const overdue = companies.filter(c => (daysLeft(c.retain_until) ?? 1) <= 0)

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-white">Usunięte podmioty ({companies.length})</h2>
        <p className="text-sm text-zinc-400">
          Właściciele usunęli te firmy ze swojej listy. Dane zostały w bazie. Zdecyduj, czy przywrócić firmę, przedłużyć
          przechowywanie, czy usunąć dane trwale.
        </p>
      </div>

      {overdue.length > 0 && (
        <div className="flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Termin przechowywania minął dla {overdue.length} {overdue.length === 1 ? 'podmiotu' : 'podmiotów'}. Dane nie
            są kasowane automatycznie, czekają na Twoją decyzję.
          </span>
        </div>
      )}

      <Card className="bg-zinc-900 border-zinc-800">
        {loading ? (
          <div className="flex items-center justify-center p-10 text-zinc-400">
            <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Ładowanie…
          </div>
        ) : companies.length === 0 ? (
          <div className="p-10 text-center text-zinc-400">Nikt nie usunął żadnego podmiotu.</div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-zinc-800 hover:bg-zinc-800/50">
                  <TableHead className="text-zinc-400">Firma</TableHead>
                  <TableHead className="text-zinc-400">Kto i kiedy usunął</TableHead>
                  <TableHead className="text-zinc-400">Dane w bazie</TableHead>
                  <TableHead className="text-zinc-400">Przechowujemy do</TableHead>
                  <TableHead className="text-right text-zinc-400">Decyzja</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {companies.map(c => {
                  const left = daysLeft(c.retain_until)
                  return (
                    <TableRow key={c.id} className="border-zinc-800 hover:bg-zinc-800/50 align-top">
                      <TableCell>
                        <div className="font-medium text-white">{c.name}</div>
                        <div className="text-xs text-zinc-400">
                          NIP {c.nip || '—'}
                          {c.city ? ` · ${c.city}` : ''}
                        </div>
                      </TableCell>
                      <TableCell className="text-zinc-300">
                        <div>
                          {c.deleted_by_user?.name || 'nieznany użytkownik'}
                          {c.deleted_by_role && (
                            <span className="ml-1 text-xs text-zinc-400">
                              ({REMOVER_ROLE[c.deleted_by_role] ?? c.deleted_by_role})
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-zinc-400">
                          {c.deleted_by_user?.email ? `${c.deleted_by_user.email} · ` : ''}
                          {fmtDateTime(c.deleted_at)}
                        </div>
                        {c.deleted_reason && (
                          <div className="mt-1 text-xs italic text-zinc-400">„{c.deleted_reason}”</div>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-zinc-300">
                        <div>{c.members} os. z dostępem</div>
                        <div>{c.sales_invoices} faktur sprzedaży</div>
                        <div>{c.ksef_invoices} faktur z KSeF</div>
                      </TableCell>
                      <TableCell>
                        <div className="text-zinc-300">{fmtDate(c.retain_until)}</div>
                        {left !== null && (
                          <Badge
                            className={
                              left <= 0
                                ? 'mt-1 bg-amber-500/20 text-amber-300 border-amber-500/30'
                                : 'mt-1 bg-zinc-700 text-zinc-300'
                            }
                          >
                            {left <= 0 ? 'termin minął' : `jeszcze ${left} dni`}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap justify-end gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy === c.id}
                            className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
                            onClick={() => post({ action: 'restore', companyId: c.id }, `Przywrócono ${c.name}`)}
                          >
                            <ArchiveRestore className="mr-1 h-4 w-4" /> Przywróć
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy === c.id}
                            className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
                            onClick={() => {
                              const base =
                                c.retain_until && left !== null && left > 0 ? new Date(c.retain_until) : new Date()
                              base.setDate(base.getDate() + 30)
                              setRetention({ company: c, date: base.toISOString().slice(0, 10) })
                            }}
                          >
                            <CalendarClock className="mr-1 h-4 w-4" /> Przechowaj dłużej
                          </Button>
                          {purgeEnabled ? (
                            <Button
                              size="sm"
                              disabled={busy === c.id}
                              className="bg-red-600 text-white hover:bg-red-700"
                              onClick={() => setPurge({ company: c, typed: '' })}
                            >
                              <Trash2 className="mr-1 h-4 w-4" /> Usuń trwale
                            </Button>
                          ) : (
                            <span className="self-center text-xs text-zinc-400">Trwałe usuwanie wyłączone</span>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      <Card className="bg-zinc-900 border-zinc-800">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-white">
            <History className="h-4 w-4" /> Historia decyzji
          </CardTitle>
          <CardDescription className="text-zinc-400">Zostaje w bazie także po trwałym usunięciu firmy.</CardDescription>
        </CardHeader>
        <CardContent>
          {events.length === 0 ? (
            <p className="text-sm text-zinc-400">Brak wpisów.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {events.map(e => (
                <li key={e.id} className="flex flex-wrap gap-x-2 text-zinc-300">
                  <span className="text-zinc-400">{fmtDateTime(e.created_at)}</span>
                  <span className="font-medium text-white">{ACTION_LABEL[e.action]}</span>
                  <span>
                    {e.company_name}
                    {e.company_nip ? ` (NIP ${e.company_nip})` : ''}
                  </span>
                  <span className="text-zinc-400">· {e.actor_name || 'system'}</span>
                  {e.files === 'pending' && <span className="text-amber-300">· pliki czekają na usunięcie</span>}
                  {e.files === 'stuck' && (
                    <span className="text-red-400">· plików nie udało się usunąć, zgłoś to do pomocy technicznej</span>
                  )}
                  {e.action === 'retention_set' && typeof e.details?.to === 'string' && (
                    <span className="text-zinc-400">· do {fmtDate(e.details.to as string)}</span>
                  )}
                  {e.action === 'deleted' && typeof e.details?.reason === 'string' && e.details.reason && (
                    <span className="italic text-zinc-400">· „{e.details.reason as string}”</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Przedłużenie przechowywania */}
      <Dialog open={!!retention} onOpenChange={o => !o && setRetention(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Do kiedy przechowywać dane?</DialogTitle>
            <DialogDescription>{retention?.company.name}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="retain-until">Przechowuj do</Label>
            <Input
              id="retain-until"
              type="date"
              value={retention?.date ?? ''}
              min={new Date().toISOString().slice(0, 10)}
              onChange={e => retention && setRetention({ ...retention, date: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">
              Po tej dacie dane nadal nie znikną same. Firma pojawi się tutaj jako „termin minął”.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRetention(null)}>
              Anuluj
            </Button>
            <Button
              disabled={!retention?.date || busy !== null}
              onClick={async () => {
                if (!retention) return
                const ok = await post(
                  { action: 'set-retention', companyId: retention.company.id, retainUntil: retention.date },
                  'Zapisano termin przechowywania',
                )
                if (ok) setRetention(null)
              }}
            >
              Zapisz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Trwałe usunięcie z potwierdzeniem */}
      <Dialog open={!!purge} onOpenChange={o => !o && setPurge(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-red-600">Usunąć dane trwale?</DialogTitle>
            <DialogDescription>
              Skasujemy firmę {purge?.company.name} razem z fakturami, dokumentami, integracją KSeF i dostępami
              użytkowników. Tego nie da się cofnąć. W historii zostanie tylko wpis o usunięciu.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="purge-confirm">
              {purge?.company.nip
                ? `Wpisz NIP firmy (${purge.company.nip}), żeby potwierdzić`
                : 'Wpisz dokładną nazwę firmy, żeby potwierdzić'}
            </Label>
            <Input
              id="purge-confirm"
              autoComplete="off"
              value={purge?.typed ?? ''}
              onChange={e => purge && setPurge({ ...purge, typed: e.target.value })}
            />
            <Label htmlFor="purge-reason">
              Powód (wymagany, gdy firma ma dokumenty księgowe w okresie przechowywania)
            </Label>
            <Input
              id="purge-reason"
              autoComplete="off"
              placeholder="np. polecenie administratora danych z dnia…"
              value={purge?.reason ?? ''}
              onChange={e => purge && setPurge({ ...purge, reason: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">
              Trwałe usunięcie działa dopiero po terminie przechowywania danych (kolumna „Trzymamy do”).
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPurge(null)}>
              Anuluj
            </Button>
            <Button
              className="bg-red-600 text-white hover:bg-red-700"
              disabled={!purge?.typed || busy !== null}
              onClick={async () => {
                if (!purge) return
                const ok = await post(
                  { action: 'purge', companyId: purge.company.id, confirmNip: purge.typed, reason: purge.reason ?? '' },
                  `Usunięto trwale ${purge.company.name}`,
                )
                if (ok) setPurge(null)
              }}
            >
              Usuń trwale
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
