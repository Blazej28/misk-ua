'use client'

import { APP_LOCALE, HOME_CURRENCY } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { BellRing, Calculator, Loader2, Save, Search, Send, Settings2 } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { api } from '@/lib/http/client'
import { currentMonth, monthLabel, monthLabelLower, recentMonths, shiftMonth } from '@/lib/months'
import {
  OBLIGATION_LABEL,
  OBLIGATION_TYPES,
  STATE_LABEL,
  dueDateFor,
  obligationState,
  templateApplies,
  type CellState,
  type Template,
} from '@/lib/office/core'
import { ClientSettingsDialog, type OfficeSettings, type StaffMember } from '@/components/office/client-settings-dialog'
import { InfoTip } from '@/components/personal/info-tip'
import { ClientsPageTabs } from '@/components/nav/page-tabs'
import { todayInCountry } from '@/lib/today'

interface Obligation {
  id: string
  tax_type: string
  amount: number
  paid_amount: number
  due_date: string | null
  sent_at: string | null
  status: string
  account_number: string | null
  client_paid_at: string | null
  reminder_sent_at: string | null
}
interface ClientRow {
  id: string
  name: string
  nip: string | null
  tax_form: string
  templates: Template[]
  template_saved: boolean
  obligations: Obligation[]
  settings: (OfficeSettings & { company_id: string }) | null
}
type Draft = Record<string, Record<string, { amount: string; due_date: string; account_number: string }>>

const STATE_CLS: Partial<Record<CellState, string>> = {
  draft: 'border-amber-300 text-amber-700',
  sent: 'border-sky-200 bg-sky-50 text-sky-700',
  client_paid: 'border-teal-200 bg-teal-50 text-teal-700',
  partial: 'border-amber-200 bg-amber-50 text-amber-800',
  overdue: 'border-red-200 bg-red-50 text-red-700',
  paid: 'border-emerald-200 bg-emerald-50 text-emerald-700',
}
const pln = (v: number) => (Number(v) || 0).toLocaleString('uk-UA', { style: 'currency', currency: 'UAH' })
const today = () => todayInCountry()
const order = (t: string) => OBLIGATION_TYPES.findIndex(x => x.type === t)

/** Pozycje klienta w okresie: z szablonu (kwartalne tylko w miesiącu kończącym kwartał) i już zapisane. */
function lines(c: ClientRow, period: string): string[] {
  const types = new Set(c.templates.filter(t => templateApplies(t, period)).map(t => t.tax_type))
  for (const o of c.obligations) types.add(o.tax_type)
  return [...types].sort((a, b) => order(a) - order(b))
}

export default function OfficeObligationsPage() {
  const [period, setPeriod] = useState(() => shiftMonth(currentMonth(), -1))
  const [rows, setRows] = useState<ClientRow[] | null>(null)
  const [staff, setStaff] = useState<StaffMember[]>([])
  const [draft, setDraft] = useState<Draft>({})
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [settingsFor, setSettingsFor] = useState<ClientRow | null>(null)
  const [bulkDays, setBulkDays] = useState('')
  const periods = useMemo(() => recentMonths(15, currentMonth()), [])

  const load = useCallback(async () => {
    try {
      const r = await api<{ companies: ClientRow[]; staff: StaffMember[] }>(`/api/office/obligations?month=${period}`)
      setRows(r.companies)
      setStaff(r.staff)
    } catch (e) {
      toast.error((e as Error).message)
      setRows([])
    }
  }, [period])

  useEffect(() => {
    setRows(null)
    load()
  }, [load])

  // Formularz: zapisane kwoty albo podpowiedź z szablonu (stała kwota, termin, rachunek)
  useEffect(() => {
    const d: Draft = {}
    for (const c of rows ?? []) {
      d[c.id] = {}
      for (const type of lines(c, period)) {
        const o = c.obligations.find(x => x.tax_type === type)
        const t = c.templates.find(x => x.tax_type === type)
        const day = t?.due_day ?? OBLIGATION_TYPES.find(x => x.type === type)?.day ?? 20
        d[c.id][type] = {
          amount: o
            ? String(o.amount).replace('.', ',')
            : t?.default_amount != null
              ? String(t.default_amount).replace('.', ',')
              : '',
          due_date: o?.due_date ?? dueDateFor(period, day, type),
          account_number: o?.account_number ?? t?.account_number ?? '',
        }
      }
    }
    setDraft(d)
  }, [rows, period])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (rows ?? []).filter(c => !q || c.name.toLowerCase().includes(q) || (c.nip ?? '').includes(q))
  }, [rows, query])

  const filled = (id: string) => Object.entries(draft[id] ?? {}).filter(([, v]) => v.amount.trim() !== '')
  const toSend = [...selected].filter(id => filled(id).length > 0)
  const total = (id: string) =>
    filled(id).reduce((s, [, v]) => s + (Number(v.amount.replace(/\s/g, '').replace(',', '.')) || 0), 0)

  const submit = async (send: boolean, ids: string[]) => {
    const entries = ids
      .map(id => ({ company_id: id, items: filled(id).map(([tax_type, v]) => ({ tax_type, ...v })) }))
      .filter(e => e.items.length)
    if (!entries.length) return toast.error('Wpisz kwoty u zaznaczonych klientów (0 też jest kwotą)')
    setBusy(send ? 'send' : 'save')
    try {
      const r = await api<{ results: { company_id: string; error?: string }[] }>('/api/office/obligations', {
        method: 'POST',
        body: JSON.stringify({ action: 'save', month: period, send, entries }),
      })
      const errors = r.results.filter(x => x.error)
      const ok = r.results.length - errors.length
      if (ok)
        toast.success(
          send
            ? `Wysłano kwoty ${ok} klientom. Zobaczą je w powiadomieniach i na pulpicie.`
            : `Zapisano szkice u ${ok} klientów. Klienci ich nie widzą, dopóki nie wyślesz.`,
        )
      for (const e of errors) toast.error(`${rows?.find(c => c.id === e.company_id)?.name ?? e.company_id}: ${e.error}`)
      setConfirmOpen(false)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const setReminders = async () => {
    if (!selected.size) return toast.error('Zaznacz klientów')
    setBusy('remind')
    try {
      await api('/api/office/obligations', {
        method: 'POST',
        body: JSON.stringify({
          action: 'settings',
          company_ids: [...selected],
          patch: { tax_reminder_days: bulkDays.trim() === '' ? null : Number(bulkDays) },
        }),
      })
      toast.success(
        bulkDays.trim()
          ? `Przypomnienie ${bulkDays} dni po terminie włączone u ${selected.size} klientów`
          : `Przypomnienie wyłączone u ${selected.size} klientów`,
      )
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const toggle = (id: string, on: boolean) =>
    setSelected(s => {
      const n = new Set(s)
      if (on) n.add(id)
      else n.delete(id)
      return n
    })
  const allOn = visible.length > 0 && visible.every(c => selected.has(c.id))

  return (
    <div className="space-y-5">
      <ClientsPageTabs />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <Calculator className="h-6 w-6" />
            Składki i podatki klientów
            <InfoTip icon="help" label="Co tu widać?">
              ЄСВ, ПДВ, податки та рахунки за бухгалтерію всіх клієнтів в одному місці
            </InfoTip>
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={period} onValueChange={setPeriod}>
            <SelectTrigger className="w-[200px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {periods.map(p => (
                <SelectItem key={p.value} value={p.value}>
                  Okres: {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" asChild>
            <Link href="/companies/statusy">Tablica statusów</Link>
          </Button>
        </div>
      </div>

      <Card className="sticky top-2 z-10">
        <CardContent className="flex flex-col gap-3 p-3 lg:flex-row lg:items-center">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={allOn}
              onCheckedChange={v => setSelected(v ? new Set(visible.map(c => c.id)) : new Set())}
            />
            Zaznacz wszystkich ({selected.size})
          </label>
          <div className="relative lg:w-64">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder="Szukaj klienta lub NIP"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
            <div className="flex items-center gap-1">
              <Input
                className="h-9 w-16"
                inputMode="numeric"
                placeholder="dni"
                value={bulkDays}
                onChange={e => setBulkDays(e.target.value.replace(/\D/g, '').slice(0, 2))}
              />
              <Button
                variant="outline"
                onClick={setReminders}
                disabled={!!busy || !selected.size}
                title="Przypomnienie dla klienta X dni po terminie, gdy nie zapłacił"
              >
                {busy === 'remind' ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <BellRing className="mr-2 h-4 w-4" />
                )}
                Ustaw przypomnienie
              </Button>
            </div>
            <Button variant="outline" onClick={() => submit(false, [...selected])} disabled={!!busy || !selected.size}>
              {busy === 'save' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              Zapisz szkice
            </Button>
            <Button
              onClick={() =>
                toSend.length ? setConfirmOpen(true) : toast.error('Zaznacz klientów z wpisanymi kwotami')
              }
              disabled={!!busy}
            >
              <Send className="mr-2 h-4 w-4" />
              Надіслати податки ({toSend.length})
            </Button>
          </div>
        </CardContent>
      </Card>

      {rows === null ? (
        <div className="flex justify-center p-10">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : visible.length === 0 ? (
        <p className="py-10 text-center text-muted-foreground">Brak klientów.</p>
      ) : (
        <div className="space-y-3">
          {visible.map(c => {
            const types = lines(c, period)
            const st = obligationState(c.obligations, today())
            return (
              <Card key={c.id} className={selected.has(c.id) ? 'ring-2 ring-primary/40' : ''}>
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Checkbox checked={selected.has(c.id)} onCheckedChange={v => toggle(c.id, !!v)} />
                    <span className="font-semibold">{c.name}</span>
                    {c.tax_form && <span className="text-xs text-muted-foreground">{c.tax_form}</span>}
                    {st !== 'none' && (
                      <Badge variant="outline" className={STATE_CLS[st]}>
                        {STATE_LABEL[st]}
                      </Badge>
                    )}
                    {!c.template_saved && (
                      <Badge variant="outline" className="text-muted-foreground">
                        pozycje podpowiedziane
                      </Badge>
                    )}
                    {c.settings?.tax_reminder_days ? (
                      <Badge variant="outline" className="text-muted-foreground">
                        <BellRing className="mr-1 h-3 w-3" /> po {c.settings.tax_reminder_days} dn.
                      </Badge>
                    ) : null}
                    <span className="ml-auto text-sm tabular-nums text-muted-foreground">{pln(total(c.id))}</span>
                    <Button size="sm" variant="ghost" onClick={() => setSettingsFor(c)}>
                      <Settings2 className="mr-1 h-4 w-4" /> Ustawienia
                    </Button>
                  </div>
                  {types.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      Brak pozycji w tym okresie. Włącz je w „Ustawienia”.
                    </p>
                  ) : (
                    <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                      {types.map(type => {
                        const o = c.obligations.find(x => x.tax_type === type)
                        const d = draft[c.id]?.[type]
                        if (!d) return null
                        const s = o ? obligationState([o], today()) : null
                        const upd = (patch: Partial<typeof d>) =>
                          setDraft(v => ({ ...v, [c.id]: { ...v[c.id], [type]: { ...v[c.id][type], ...patch } } }))
                        return (
                          <div key={type} className="space-y-1.5 rounded-lg border p-2">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium">{OBLIGATION_LABEL[type] ?? type}</span>
                              {s && (
                                <Badge variant="outline" className={`ml-auto text-[11px] ${STATE_CLS[s] ?? ''}`}>
                                  {STATE_LABEL[s]}
                                </Badge>
                              )}
                            </div>
                            <div className="grid grid-cols-[1fr_130px] gap-1.5">
                              <Input
                                className="h-8"
                                inputMode="decimal"
                                placeholder="kwota"
                                value={d.amount}
                                onChange={e => upd({ amount: e.target.value })}
                              />
                              <Input
                                className="h-8"
                                type="date"
                                aria-label="Termin płatności"
                                value={d.due_date}
                                onChange={e => upd({ due_date: e.target.value })}
                              />
                            </div>
                            <Input
                              className="h-8 font-mono text-xs"
                              placeholder="rachunek"
                              value={d.account_number}
                              onChange={e => upd({ account_number: e.target.value })}
                            />
                          </div>
                        )
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Okres {monthLabel(period)}: podatki i składki za ten miesiąc płaci się w następnym. Zapłatę rozpoznajemy z
        wyciągów („Wyślij podatki klientowi”), a klient może też kliknąć „Zapłacone”.
      </p>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Wysłać kwoty za {monthLabelLower(period)}?</DialogTitle>
            <DialogDescription>
              {toSend.length} {toSend.length === 1 ? 'klient dostanie' : 'klientów dostanie'} powiadomienie w aplikacji
              z kwotami, terminami i rachunkami. Miesiąc przejdzie w status „Podatki do zapłaty”.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-60 space-y-1 overflow-y-auto text-sm">
            {toSend.map(id => {
              const c = rows?.find(x => x.id === id)
              return (
                <li key={id} className="flex justify-between gap-2">
                  <span className="truncate">{c?.name}</span>
                  <span className="tabular-nums">{pln(total(id))}</span>
                </li>
              )
            })}
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={() => submit(true, toSend)} disabled={busy === 'send'}>
              {busy === 'send' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
              Wyślij
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {settingsFor && (
        <ClientSettingsDialog
          open={!!settingsFor}
          onOpenChange={o => !o && setSettingsFor(null)}
          company={settingsFor}
          settings={settingsFor.settings}
          staff={staff}
          templates={settingsFor.templates}
          onSaved={load}
        />
      )}
    </div>
  )
}
