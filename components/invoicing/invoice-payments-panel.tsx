'use client'

import { APP_LOCALE } from '@/lib/country'
import { ModuleOnly } from '@/components/modules/module-only'
import { useCallback, useEffect, useRef, useState } from 'react'
import { newRequestKey } from '@/lib/http/request-key'
import Link from 'next/link'
import { Banknote, ChevronDown, FolderKanban, Loader2, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useModuleEnabled } from '@/lib/use-company-access'
import { api } from './api'
import { PAID_TEXTS } from '@/lib/invoicing/paid-status-texts'
import { ProjectSelect } from './project-select'
import { InvoiceDeductions } from './invoice-deductions'
import { todayInCountry } from '@/lib/today'

export type InvoiceSource = 'app' | 'ksef' | 'archive'

interface Summary {
  gross: number
  retention: number
  paid: number
  dueNow: number
  remainingNow: number
  retentionHeld: number
  remaining: number
  /** do zapłaty razem, po korektach na minus */
  total: number
  retentionWithheld: boolean
}
interface Payment {
  id: string
  amount: number
  payment_date: string
  method: string
  kind: 'payment' | 'retention_release'
  note: string | null
  /** Kompensata: faktura przeciwstawna / nota kompensacyjna */
  offset_doc?: string | null
  source: 'manual' | 'bank_file' | 'bank_api' | 'import'
}
interface PaymentsData {
  invoice: {
    company_id: string
    currency: string
    status: string
    payment_status: string
    retention_amount: number
    retention_due_date: string | null
    project_id: string | null
  }
  summary: Summary
  payments: Payment[]
  project: { id: string; name: string; retention_due_date: string | null } | null
}
interface ProjectOption {
  id: string
  name: string
  status: string
}

const METHOD: Record<string, string> = {
  transfer: 'przelew',
  cash: 'gotówka',
  card: 'karta',
  compensation: 'взаємозалік',
  other: 'inna',
}
const SOURCE: Record<string, string> = {
  manual: 'ręcznie',
  bank_file: 'z wyciągu',
  bank_api: 'z banku',
  import: 'z poprzedniego programu',
}

export const money = (n: number, cur = 'UAH') =>
  new Intl.NumberFormat('uk-UA', { style: 'currency', currency: cur || 'UAH' }).format(Number(n) || 0)

export function paymentBadge(status: string, s?: Pick<Summary, 'retentionWithheld'>) {
  if (status === 'paid')
    return { label: 'zapłacona', className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' }
  if (s?.retentionWithheld)
    return { label: 'kaucja zatrzymana', className: 'bg-sky-500/10 text-sky-700 dark:text-sky-400' }
  if (status === 'partial')
    return { label: 'częściowo zapłacona', className: 'bg-amber-500/10 text-amber-700 dark:text-amber-400' }
  return { label: 'do zapłaty', className: 'bg-red-500/10 text-red-700 dark:text-red-400' }
}

const today = () => todayInCountry()

/** Wpłaty (także częściowe), kaucja gwarancyjna i projekt faktury sprzedaży. */
export function InvoicePaymentsPanel({
  source,
  id,
  onChanged,
}: {
  source: InvoiceSource
  id: string
  onChanged?: () => void
}) {
  const [data, setData] = useState<PaymentsData | null>(null)
  const [projects, setProjects] = useState<ProjectOption[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(today())
  const [method, setMethod] = useState('transfer')
  const [note, setNote] = useState('')
  const [offsetDoc, setOffsetDoc] = useState('')
  const [kind, setKind] = useState<'payment' | 'retention_release'>('payment')
  const [retEdit, setRetEdit] = useState(false)
  const [retMode, setRetMode] = useState<'pct' | 'amount'>('pct')
  const [retValue, setRetValue] = useState('')
  const [retDue, setRetDue] = useState('')
  const retentionOn = useModuleEnabled(data?.invoice.company_id, 'retention')

  const load = useCallback(async () => {
    try {
      const d = await api<PaymentsData>(`/api/invoicing/payments?source=${source}&id=${id}`)
      setData(d)
      if (source === 'archive') return
      api<{ projects: ProjectOption[] }>(`/api/projects?company_id=${d.invoice.company_id}`)
        .then(r => setProjects(r.projects))
        .catch(() => {})
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [source, id])
  useEffect(() => {
    load()
  }, [load])

  // Jeden klucz na otwarty formularz: ponowienie po zerwanym połączeniu nie doda wpłaty drugi raz
  const payKey = useRef('')
  const run = async (name: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(name)
    try {
      await fn()
      toast.success(ok)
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

  if (!data) {
    return (
      <div className="flex items-center gap-2 rounded-lg border p-4 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie płatności…
      </div>
    )
  }
  const { summary: s, invoice: inv } = data
  const cur = inv.currency
  const badge = paymentBadge(inv.payment_status, s)
  const canPay = inv.status === 'issued'
  // Moduł kaucji wyłączony: chowamy ustawianie kaucji. Faktura, która już ma kaucję, dalej ją pokazuje,
  // żeby dało się ją rozliczyć (inaczej zniknęłaby kwota, której kontrahent jeszcze nie zapłacił).
  const retentionUi = retentionOn || s.retention > 0

  const openAdd = (k: 'payment' | 'retention_release') => {
    setKind(k)
    setAmount(String(k === 'retention_release' ? s.retentionHeld : s.remainingNow || s.remaining))
    setDate(today())
    setNote('')
    payKey.current = newRequestKey()
    setAdding(true)
  }

  const addPayment = async () => {
    const send = (confirm: boolean) =>
      api('/api/invoicing/payments', {
        method: 'POST',
        body: JSON.stringify({
          source,
          id,
          amount,
          payment_date: date,
          method,
          note,
          kind,
          offset_doc: method === 'compensation' ? offsetDoc : null,
          request_key: payKey.current,
          confirm,
        }),
      })
    const ok = await run(
      'add',
      () =>
        send(false).catch(e => {
          const more = (e as { data?: { needs_confirm?: boolean } }).data?.needs_confirm
          if (
            more &&
            window.confirm(`${(e as Error).message}.\n\nCzy na pewno dodać wpłatę większą niż reszta do zapłaty?`)
          )
            return send(true)
          throw e
        }),
      'Dodano wpłatę',
    )
    if (ok) setAdding(false)
  }

  const saveRetention = async () => {
    const ok = await run(
      'ret',
      () =>
        api('/api/invoicing/retention', {
          method: 'POST',
          body: JSON.stringify({
            source,
            id,
            ...(retMode === 'pct' ? { retention_percent: retValue || 0 } : { retention_amount: retValue || 0 }),
            retention_due_date: retDue || null,
          }),
        }),
      'Zapisano kaucję',
    )
    if (ok) setRetEdit(false)
  }

  const setProject = (projectId: string) =>
    run(
      'project',
      () =>
        api('/api/invoicing/retention', {
          method: 'POST',
          body: JSON.stringify({ source, id, project_id: projectId || null }),
        }),
      projectId ? 'Dołączono do projektu' : 'Odłączono od projektu',
    )

  const createProject = async (name: string) => {
    try {
      const { project } = await api<{ project: ProjectOption }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify({ company_id: inv.company_id, name }),
      })
      setProjects(prev => [project, ...prev])
      await api('/api/invoicing/retention', {
        method: 'POST',
        body: JSON.stringify({ source, id, project_id: project.id }),
      })
      toast.success(`Utworzono projekt „${project.name}” i dołączono fakturę`)
      await load()
      onChanged?.()
    } catch (e) {
      toast.error((e as Error).message)
      throw e
    }
  }

  return (
    <div className="space-y-4 rounded-lg border p-4 print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Banknote className="h-5 w-5 text-muted-foreground" />
          <h2 className="font-semibold">Płatności</h2>
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${badge.className}`}>{badge.label}</span>
        </div>
        {canPay && (
          <div className="flex flex-wrap gap-2">
            {s.remainingNow > 0 && (
              <Button size="sm" onClick={() => openAdd('payment')} disabled={!!busy}>
                <Plus className="mr-1 h-4 w-4" /> Dodaj wpłatę
              </Button>
            )}
            {retentionUi && s.remainingNow === 0 && s.retentionHeld > 0 && (
              <Button size="sm" onClick={() => openAdd('retention_release')} disabled={!!busy}>
                <ShieldCheck className="mr-1 h-4 w-4" /> Zwrot kaucji
              </Button>
            )}
          </div>
        )}
      </div>

      <div className={`grid grid-cols-2 gap-3 text-sm ${retentionUi ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
        <Stat
          label="Brutto"
          value={money(s.gross, cur)}
          hint={s.total < s.gross - 0.005 ? `po korekcie ${money(s.total, cur)}` : undefined}
        />
        <Stat label="Zapłacono" value={money(s.paid, cur)} />
        <Stat
          label={s.retention > 0 ? 'Do zapłaty teraz' : 'Pozostało'}
          value={money(s.retention > 0 ? s.remainingNow : s.remaining, cur)}
          strong={s.remainingNow > 0}
        />
        {retentionUi && (
          <Stat
            label="Kaucja zatrzymana"
            value={s.retention > 0 ? money(s.retentionHeld, cur) : '—'}
            hint={
              s.retention > 0
                ? `z ${money(s.retention, cur)}${inv.retention_due_date ? ` · zwrot ${inv.retention_due_date}` : ''}`
                : undefined
            }
          />
        )}
      </div>

      {inv.project_id && source !== 'archive' && (
        <InvoiceDeductions
          source={source}
          id={id}
          currency={cur}
          canEdit={canPay}
          reloadKey={data}
          onChanged={() => {
            load()
            onChanged?.()
          }}
        />
      )}

      {adding && (
        <div className="grid gap-3 rounded-md bg-muted/50 p-3 sm:grid-cols-5">
          <div className="space-y-1">
            <Label className="text-xs">{kind === 'retention_release' ? 'Kwota zwrotu kaucji' : 'Kwota wpłaty'}</Label>
            <Input
              aria-label={kind === 'retention_release' ? 'Kwota zwrotu kaucji' : 'Kwota wpłaty'}
              inputMode="decimal"
              value={amount}
              onChange={e => setAmount(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Data</Label>
            <Input aria-label="Data" type="date" value={date} onChange={e => setDate(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Sposób</Label>
            <select
              aria-label="Sposób"
              className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              value={method}
              onChange={e => setMethod(e.target.value)}
            >
              {Object.entries(METHOD).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Uwagi</Label>
            <Input aria-label="Uwagi" value={note} onChange={e => setNote(e.target.value)} placeholder="np. rata 1" />
          </div>
          {method === 'compensation' && (
            <div className="space-y-1">
              <Label className="text-xs">{PAID_TEXTS.offsetDoc}</Label>
              <Input
                aria-label={PAID_TEXTS.offsetDoc}
                value={offsetDoc}
                maxLength={200}
                onChange={e => setOffsetDoc(e.target.value)}
                placeholder={PAID_TEXTS.offsetDocPlaceholder}
              />
            </div>
          )}
          <div className="flex items-end gap-2">
            <Button size="sm" onClick={addPayment} disabled={busy === 'add'}>
              {busy === 'add' && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Zapisz
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
              Anuluj
            </Button>
          </div>
        </div>
      )}

      {data.payments.length > 0 ? (
        <div className="text-sm">
          <div className="hidden grid-cols-[6.5rem_9.5rem_9rem_minmax(0,1fr)_2rem] gap-3 pb-1 text-xs text-muted-foreground sm:grid">
            <span>Data</span>
            <span className="text-right">Kwota</span>
            <span>Sposób</span>
            <span>Opis</span>
            <span />
          </div>
          <ul className="divide-y border-t">
            {data.payments.map(p => (
              <PaymentRow
                key={p.id}
                p={p}
                cur={cur}
                disabled={!!busy}
                onDelete={() => {
                  if (!window.confirm('Usunąć tę wpłatę?')) return
                  run('del', () => api(`/api/invoicing/payments/${p.id}`, { method: 'DELETE' }), 'Usunięto wpłatę')
                }}
              />
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Brak zarejestrowanych wpłat.</p>
      )}

      {(retentionOn || source !== 'archive') && (
        <div className="grid gap-4 border-t pt-4 sm:grid-cols-2">
          {retentionOn && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium">Kaucja gwarancyjna</p>
                {!retEdit && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setRetMode(s.retention > 0 ? 'amount' : 'pct')
                      setRetValue(s.retention > 0 ? String(s.retention) : '')
                      setRetDue(inv.retention_due_date ?? '')
                      setRetEdit(true)
                    }}
                  >
                    {s.retention > 0 ? 'Zmień' : 'Ustaw kaucję'}
                  </Button>
                )}
              </div>
              {!retEdit ? (
                <p className="text-sm text-muted-foreground">
                  {s.retention > 0
                    ? `${money(s.retention, cur)} (${((s.retention / (s.gross || 1)) * 100).toFixed(1)}% brutto) zatrzymane za należyte wykonanie${inv.retention_due_date ? `, zwrot ${inv.retention_due_date}` : ''}.`
                    : 'Brak. Jeśli zamawiający zatrzymuje część zapłaty jako kaucję, ustaw ją tutaj.'}
                </p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Jak liczyć</Label>
                    <select
                      aria-label="Jak liczyć"
                      className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                      value={retMode}
                      onChange={e => setRetMode(e.target.value as 'pct' | 'amount')}
                    >
                      <option value="pct">% brutto</option>
                      <option value="amount">kwota</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{retMode === 'pct' ? 'Procent' : 'Kwota'}</Label>
                    <Input
                      aria-label={retMode === 'pct' ? 'Procent' : 'Kwota'}
                      inputMode="decimal"
                      value={retValue}
                      onChange={e => setRetValue(e.target.value)}
                      placeholder={retMode === 'pct' ? 'np. 5' : ''}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Termin zwrotu</Label>
                    <Input
                      aria-label="Termin zwrotu"
                      type="date"
                      value={retDue}
                      onChange={e => setRetDue(e.target.value)}
                      disabled={!!data.project?.retention_due_date}
                    />
                  </div>
                  {data.project?.retention_due_date && (
                    <p className="text-xs text-muted-foreground sm:col-span-3">
                      Termin zwrotu wynika z projektu i zmienia się w karcie projektu.
                    </p>
                  )}
                  <div className="flex gap-2 sm:col-span-3">
                    <Button size="sm" onClick={saveRetention} disabled={busy === 'ret'}>
                      {busy === 'ret' && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Zapisz
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setRetEdit(false)}>
                      Anuluj
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {source !== 'archive' && (
            <ModuleOnly module="projects">
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  <FolderKanban className="h-4 w-4 text-muted-foreground" /> Projekt
                </p>
                <div className="flex gap-2">
                  <div className="min-w-0 flex-1">
                    <ProjectSelect
                      projects={projects}
                      value={inv.project_id}
                      disabled={busy === 'project'}
                      onChange={pid => setProject(pid ?? '')}
                      onCreate={createProject}
                    />
                  </div>
                  {inv.project_id && (
                    <Button size="sm" variant="outline" asChild>
                      <Link href={`/invoices/projects/${inv.project_id}`}>Otwórz</Link>
                    </Button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {projects.length === 0
                    ? 'Nie masz jeszcze projektów. Wybierz „+ Dodaj projekt”, aby utworzyć pierwszy.'
                    : retentionOn
                      ? 'Projekt łączy kilka faktur w jedną paczkę i przypomina o zwrocie kaucji.'
                      : 'Projekt łączy kilka faktur w jedną paczkę.'}
                </p>
              </div>
            </ModuleOnly>
          )}
        </div>
      )}
    </div>
  )
}

function Stat({ label, value, hint, strong }: { label: string; value: string; hint?: string; strong?: boolean }) {
  return (
    <div className="rounded-md bg-muted/40 p-2.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`tabular-nums ${strong ? 'font-semibold' : 'font-medium'}`}>{value}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

/** Jedna wpłata: data i kwota bez zawijania, długi opis z wyciągu skrócony do jednej linii z możliwością rozwinięcia. */
function PaymentRow({
  p,
  cur,
  disabled,
  onDelete,
}: {
  p: Payment
  cur: string
  disabled: boolean
  onDelete: () => void
}) {
  const [open, setOpen] = useState(false)
  const note = [p.note?.trim(), p.offset_doc?.trim() ? PAID_TEXTS.offsetDocShort(p.offset_doc.trim()) : '']
    .filter(Boolean)
    .join(' · ')
  const long = note.length > 70
  const how = `${METHOD[p.method] ?? p.method} · ${SOURCE[p.source] ?? p.source}`
  return (
    <li className="grid grid-cols-[1fr_auto_2rem] items-start gap-x-3 gap-y-1 py-2 sm:grid-cols-[6.5rem_9.5rem_9rem_minmax(0,1fr)_2rem]">
      <span className="whitespace-nowrap tabular-nums text-muted-foreground sm:text-foreground">{p.payment_date}</span>
      <span className="whitespace-nowrap text-right font-medium tabular-nums">{money(p.amount, cur)}</span>
      <span className="hidden whitespace-nowrap text-muted-foreground sm:block">{how}</span>
      <div className="col-span-2 min-w-0 sm:col-span-1 sm:col-start-4 sm:row-start-1">
        <p className="text-xs text-muted-foreground sm:hidden">{how}</p>
        {(p.kind === 'retention_release' || note) && (
          <button
            type="button"
            className={`flex w-full min-w-0 items-start gap-1 text-left ${long ? 'cursor-pointer' : 'cursor-default'}`}
            onClick={() => long && setOpen(o => !o)}
            aria-expanded={long ? open : undefined}
            title={long && !open ? note : undefined}
          >
            <span className={`min-w-0 flex-1 ${open ? 'break-words' : 'truncate'}`}>
              {p.kind === 'retention_release' && (
                <Badge variant="secondary" className="mr-1">
                  zwrot kaucji
                </Badge>
              )}
              {note}
            </span>
            {long && (
              <ChevronDown
                className={`mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`}
              />
            )}
          </button>
        )}
      </div>
      <Button
        size="icon"
        variant="ghost"
        className="col-start-3 row-start-1 h-7 w-7 justify-self-end sm:col-start-5"
        disabled={disabled}
        onClick={onDelete}
        aria-label="Usuń wpłatę"
      >
        <Trash2 className="h-4 w-4" />
      </Button>
    </li>
  )
}
