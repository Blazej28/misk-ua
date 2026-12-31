'use client'

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import {
  AlertTriangle,
  CheckCircle2,
  FileCode2,
  FileUp,
  HardHat,
  Loader2,
  Search,
  Shield,
  UserPlus,
} from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api } from '@/lib/http/client'
import { currentMonth, monthLabelLower, recentMonths, shiftMonth } from '@/lib/months'
import { fmtAmount } from '@/lib/personal/format'
import { PEL_LABEL, ZUS_STATE_LABEL, balanceSummary } from '@/lib/zus/status'
import { BalanceDialog } from '@/components/zus-clients/zus-balance-dialog'
import { type Row, type Filter, STATE_CLS, fmtDate } from '@/components/zus-clients/zus-clients-shared'
import { IwaDialog } from '@/components/zus-clients/zus-iwa-dialog'
import { KeduDialog } from '@/components/zus-clients/zus-kedu-dialog'
import { PelDialog } from '@/components/zus-clients/zus-pel-dialog'
import { RegistrationsDialog } from '@/components/zus-clients/zus-registrations-dialog'
import { ClientsPageTabs } from '@/components/nav/page-tabs'
import { todayInCountry } from '@/lib/today'

function ZusClientsView() {
  // Kafelek „Zaległości w ZUS” na Panelu księgowej otwiera od razu przefiltrowaną listę
  const params = useSearchParams()
  const [month, setMonth] = useState(() => shiftMonth(currentMonth(), -1))
  const [rows, setRows] = useState<Row[] | null>(null)
  const [today, setToday] = useState(() => todayInCountry())
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>(() => (params.get('filter') === 'arrears' ? 'arrears' : 'all'))
  const [busy, setBusy] = useState<string | null>(null)
  const [balanceFor, setBalanceFor] = useState<Row | null>(null)
  const [pelFor, setPelFor] = useState<Row | null>(null)
  const [keduFor, setKeduFor] = useState<Row | null>(null)
  const [regFor, setRegFor] = useState<Row | null>(null)
  const [iwaFor, setIwaFor] = useState<Row | null>(null)
  const months = useMemo(() => recentMonths(15, currentMonth()), [])

  const load = useCallback(async () => {
    try {
      const r = await api<{ companies: Row[]; today: string }>(`/api/office/zus?month=${month}`)
      setRows(r.companies)
      setToday(r.today)
    } catch (e) {
      toast.error((e as Error).message)
      setRows([])
    }
  }, [month])

  useEffect(() => {
    load()
  }, [load])

  const all = rows ?? []
  const hasArrears = (r: Row) => balanceSummary(r.balance, today).kind === 'arrears'
  const counts = {
    arrears: all.filter(hasArrears).length,
    arrearsSum: all.filter(hasArrears).reduce((a, r) => a + (r.balance?.arrears ?? 0), 0),
    to_declare: all.filter(r => r.state === 'to_declare').length,
    overdue: all.filter(r => r.state === 'overdue').length,
    no_pel: all.filter(r => r.pel_status !== 'yes').length,
    registrations: all.reduce((a, r) => a + (r.registrations_pending ?? 0), 0),
    mzp: all.filter(r => r.mzp_to_verify).length,
  }
  const visible = all.filter(r => {
    const s = q.trim().toLowerCase()
    if (s && !r.name.toLowerCase().includes(s) && !(r.nip ?? '').includes(s)) return false
    if (filter === 'arrears') return hasArrears(r)
    if (filter === 'to_declare') return r.state === 'to_declare'
    if (filter === 'overdue') return r.state === 'overdue'
    if (filter === 'no_pel') return r.pel_status !== 'yes'
    if (filter === 'registrations') return (r.registrations_pending ?? 0) > 0
    if (filter === 'mzp') return !!r.mzp_to_verify
    return true
  })

  const post = async (key: string, body: Record<string, unknown>) => {
    setBusy(key)
    try {
      await api('/api/office/zus', { method: 'POST', body: JSON.stringify(body) })
      await load()
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(null)
    }
  }

  const tiles: { id: Filter; label: string; value: string; hint: string; warn: boolean }[] = [
    {
      id: 'arrears',
      label: 'Zaległości w ZUS',
      value: String(counts.arrears),
      hint: counts.arrears ? `razem ${fmtAmount(counts.arrearsSum)} zł` : 'wg ostatnich odczytów z eZUS',
      warn: counts.arrears > 0,
    },
    {
      id: 'to_declare',
      label: 'DRA do wysłania',
      value: String(counts.to_declare),
      hint: `za ${monthLabelLower(month)}`,
      warn: counts.to_declare > 0,
    },
    {
      id: 'overdue',
      label: 'Po terminie',
      value: String(counts.overdue),
      hint: 'składki niezapłacone',
      warn: counts.overdue > 0,
    },
    {
      id: 'registrations',
      label: 'Zgłoszenia ZUA / ZWUA',
      value: String(counts.registrations),
      hint: 'do wysłania – termin 7 dni',
      warn: counts.registrations > 0,
    },
    {
      id: 'mzp',
      label: 'Mały ZUS Plus do sprawdzenia',
      value: String(counts.mzp),
      hint: 'jednorazowo: wykorzystane miesiące wg eZUS (w oknie Plik KEDU)',
      warn: counts.mzp > 0,
    },
    {
      id: 'no_pel',
      label: 'Bez pełnomocnictwa PEL',
      value: String(counts.no_pel),
      hint: 'bez PEL nie widzisz konta klienta w eZUS',
      warn: false,
    },
  ]

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 md:p-6">
      <ClientsPageTabs />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <Shield className="h-6 w-6" /> ZUS klientów
          </h1>
          <p className="text-sm text-muted-foreground">
            Deklaracje, zapłata i zaległości w ZUS wszystkich klientów. Saldo pochodzi z wgranego wydruku „Stan
            rozliczeń” z eZUS – ZUS nie udostępnia go programom automatycznie.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" asChild>
            <Link href="/hr/kedu">
              <FileCode2 className="mr-2 h-4 w-4" /> Otwórz plik KEDU
            </Link>
          </Button>
          <Select value={month} onValueChange={setMonth}>
            <SelectTrigger className="w-48" aria-label="Okres">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {months.map(m => (
                <SelectItem key={m.value} value={m.value}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {tiles.map(t => (
          <button
            key={t.id}
            type="button"
            aria-pressed={filter === t.id}
            onClick={() => setFilter(f => (f === t.id ? 'all' : t.id))}
            className={`rounded-lg border p-3 text-left transition hover:bg-muted ${filter === t.id ? 'border-primary ring-1 ring-primary' : ''}`}
          >
            <div className="text-xs text-muted-foreground">{t.label}</div>
            <div className={`text-2xl font-semibold ${t.warn ? 'text-red-600 dark:text-red-400' : ''}`}>
              {rows ? t.value : '…'}
            </div>
            <div className="truncate text-xs text-muted-foreground">{t.hint}</div>
          </button>
        ))}
      </div>

      <div className="relative max-w-sm">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Szukaj klienta lub NIP" className="pl-8" />
      </div>

      {!rows ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : !visible.length ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            Brak klientów dla tego widoku.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {visible.map(r => {
            const bal = balanceSummary(r.balance, today)
            return (
              <Card key={r.id}>
                <CardContent className="grid gap-3 p-3 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_minmax(0,1.3fr)_minmax(0,1fr)] md:items-center">
                  <div className="min-w-0">
                    <Link href={`/companies/${r.id}`} className="block truncate font-medium hover:underline">
                      {r.name}
                    </Link>
                    <div className="truncate text-xs text-muted-foreground">
                      {r.nip ? `NIP ${r.nip} · ` : ''}
                      {r.tax_form} · termin do {r.due_day}. ({fmtDate(r.due_date)})
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded px-2 py-0.5 text-xs font-medium ${STATE_CLS[r.state]}`}>
                        {ZUS_STATE_LABEL[r.state]}
                      </span>
                      {r.amount > 0 && <span className="text-sm tabular-nums">{fmtAmount(r.amount)} zł</span>}
                    </div>
                    <Button
                      size="sm"
                      variant={r.declared_at ? 'ghost' : 'outline'}
                      className="h-7 px-2 text-xs"
                      disabled={busy === `d|${r.id}`}
                      onClick={() =>
                        post(`d|${r.id}`, { action: 'declared', company_id: r.id, month, value: !r.declared_at })
                      }
                    >
                      {r.declared_at ? (
                        <>
                          <CheckCircle2 className="mr-1 h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" /> DRA
                          wysłana {fmtDate(r.declared_at.slice(0, 10))}
                        </>
                      ) : (
                        'Oznacz DRA jako wysłaną'
                      )}
                    </Button>
                    {r.kedu_possible && (
                      <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setKeduFor(r)}>
                        <FileCode2 className="mr-1 h-3.5 w-3.5" /> Plik KEDU (DRA)
                        {r.kedu_generated_at && (
                          <span className="ml-1 text-muted-foreground">
                            · pobrany {fmtDate(r.kedu_generated_at.slice(0, 10))}
                          </span>
                        )}
                        {r.mzp_to_verify && (
                          <span className="ml-1 rounded bg-amber-100 px-1 text-amber-900 dark:bg-amber-500/20 dark:text-amber-100">
                            MZP: sprawdź
                          </span>
                        )}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setRegFor(r)}>
                      <UserPlus className="mr-1 h-3.5 w-3.5" /> Zgłoszenia ZUA / ZWUA
                      {!!r.registrations_pending && (
                        <span className="ml-1 rounded bg-amber-100 px-1 text-amber-900 dark:bg-amber-500/20 dark:text-amber-100">
                          {r.registrations_pending} do wysłania
                        </span>
                      )}
                    </Button>
                    <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setIwaFor(r)}>
                      <HardHat className="mr-1 h-3.5 w-3.5" /> ZUS IWA (roczna)
                    </Button>
                  </div>

                  <div className="space-y-1">
                    <div className="text-sm">
                      {bal.kind === 'none' ? (
                        <span className="text-muted-foreground">Saldo w ZUS: brak odczytu</span>
                      ) : bal.kind === 'arrears' ? (
                        <span className="inline-flex items-center gap-1 font-medium text-red-600 dark:text-red-400">
                          <AlertTriangle className="h-4 w-4" /> Zaległość {fmtAmount(bal.amount)} zł
                        </span>
                      ) : bal.kind === 'overpayment' ? (
                        <span className="text-emerald-700 dark:text-emerald-400">
                          Nadpłata {fmtAmount(bal.amount)} zł
                        </span>
                      ) : (
                        <span className="text-emerald-700 dark:text-emerald-400">Bez zaległości</span>
                      )}
                      {r.balance && (
                        <span
                          className={`ml-1 text-xs ${bal.stale ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground'}`}
                        >
                          na {fmtDate(r.balance.as_of)}
                          {bal.stale ? ' – odśwież' : ''}
                        </span>
                      )}
                    </div>
                    <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setBalanceFor(r)}>
                      <FileUp className="mr-1 h-3.5 w-3.5" /> Wgraj stan rozliczeń
                    </Button>
                  </div>

                  <div>
                    <button type="button" onClick={() => setPelFor(r)} className="text-left text-sm hover:underline">
                      <span
                        className={
                          r.pel_status === 'yes'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : r.pel_status === 'pending'
                              ? 'text-amber-700 dark:text-amber-300'
                              : 'text-muted-foreground'
                        }
                      >
                        {r.pel_status ? PEL_LABEL[r.pel_status] : 'PEL: nie ustawiono'}
                      </span>
                      {r.pel_person && (
                        <span className="block truncate text-xs text-muted-foreground">{r.pel_person}</span>
                      )}
                    </button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Kwoty i zapłata pochodzą z „Składki i podatki klientów” i z wyciągów bankowych. Termin: do 15. dla spółek z o.o.
        i akcyjnych, do 20. dla pozostałych.
      </p>

      {balanceFor && (
        <BalanceDialog row={balanceFor} onClose={() => setBalanceFor(null)} onSaved={load} today={today} />
      )}
      {keduFor && <KeduDialog row={keduFor} month={month} onClose={() => setKeduFor(null)} onDone={load} />}
      {regFor && (
        <RegistrationsDialog
          row={regFor}
          month={month}
          onClose={() => {
            setRegFor(null)
            load()
          }}
        />
      )}
      {iwaFor && <IwaDialog row={iwaFor} onClose={() => setIwaFor(null)} />}
      {pelFor && (
        <PelDialog
          row={pelFor}
          onClose={() => setPelFor(null)}
          onSave={async v => {
            if (await post(`p|${pelFor.id}`, { action: 'pel', company_id: pelFor.id, ...v })) setPelFor(null)
          }}
        />
      )}
    </div>
  )
}

export default function ZusClientsPage() {
  return (
    <Suspense fallback={null}>
      <ZusClientsView />
    </Suspense>
  )
}
