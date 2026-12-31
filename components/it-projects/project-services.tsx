'use client'

import Link from 'next/link'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  KeyRound,
  Loader2,
  MessageSquarePlus,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { money } from '@/components/invoicing/invoice-payments-panel'
import { APP_LOCALE } from '@/lib/country'
import { useApp } from '@/lib/context'
import { api } from '@/lib/http/client'
import {
  COST_MODE_LABEL,
  SERVICE_CATEGORIES,
  costMonths,
  homeAmount,
  providerDef,
  shiftMonth,
  sumCosts,
  sumUsage,
  type ProjectServicesData,
  type SecretView,
  type ServiceCost,
  type ServiceInvoice,
  type ServiceView,
} from '@/lib/it-projects/core'
import { appendUploadFile } from '@/lib/storage/staged-upload'
import { InvoiceSplitDialog } from './invoice-split-dialog'
import { ServiceDialog } from './service-dialog'
import { CostDialog, MissingDialog, SecretDialog } from './small-dialogs'
import { todayInCountry } from '@/lib/today'

const monthLabel = (m: string) =>
  new Date(`${m}-15T12:00:00Z`).toLocaleDateString(APP_LOCALE, { month: 'long', year: 'numeric' })
const quantity = (n: number) => n.toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 })
const dateTime = (iso: string) => new Date(iso).toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short' })
const daysTo = (d: string) => Math.ceil((new Date(`${d}T00:00:00`).getTime() - Date.now()) / 86_400_000)

type Dialog =
  | { kind: 'service'; service: ServiceView | null }
  | { kind: 'cost'; service: ServiceView; month: string }
  | { kind: 'secret'; service: ServiceView }
  | { kind: 'invoice'; service: ServiceView; month: string }
  | { kind: 'missing' }

/**
 * „Usługi i koszty” na karcie projektu informatycznego: co projekt ma i gdzie, koszt i zużycie po miesiącach
 * (ręcznie, stała kwota albo z portalu), klucze i hasła, pliki. Przy innym rodzaju projektu widać ją tylko, gdy są usługi.
 */
export function ProjectServices({
  projectId,
  companyId,
  isIt,
  onFileAdded,
  onInvoices,
}: {
  projectId: string
  companyId: string
  isIt: boolean
  onFileAdded: () => void
  /** Po zmianie przypisania faktur: karta projektu przelicza koszty */
  onInvoices: () => void
}) {
  const { currentUser } = useApp()
  const [data, setData] = useState<ProjectServicesData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const now = todayInCountry().slice(0, 7)
  const [month, setMonth] = useState(now)
  const [open, setOpen] = useState<string | null>(null)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      setData(await api<ProjectServicesData>(`/api/projects/${projectId}/services`))
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [projectId])
  useEffect(() => {
    void load()
  }, [load])

  if (!isIt && !data?.services.length) return null

  const run = async (key: string, work: () => Promise<void>) => {
    setBusy(key)
    try {
      await work()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const addFiles = (files: FileList) =>
    run('files', async () => {
      for (const file of Array.from(files)) {
        const fd = new FormData()
        await appendUploadFile(fd, companyId, file)
        fd.append('companyId', companyId)
        fd.append('projectId', projectId)
        fd.append('documentType', 'auto')
        const res = await fetch('/api/documents/upload', { method: 'POST', body: fd })
        const r = (await res.json().catch(() => ({}))) as { error?: string; message?: string; duplicate?: boolean }
        if (!res.ok) throw new Error(`${file.name}: ${r.error ?? 'nie udało się dodać pliku'}`)
        if (r.duplicate) toast.info(r.message ?? `${file.name}: ten plik już jest w Moich dokumentach`)
        else toast.success(`${file.name}: dodano do projektu`)
      }
      onFileAdded()
    })

  const services = data?.services ?? []
  const costs = data?.costs ?? []
  const invoices = data?.invoices ?? []
  const canEdit = !!data?.canEdit
  const cur = sumCosts(costs, month, month)
  const prev = sumCosts(costs, shiftMonth(month, -1), shiftMonth(month, -1))
  const year = sumCosts(costs, shiftMonth(month, -11), month)
  const usage = sumUsage(costs, month)
  const paidMonths = costMonths(costs, shiftMonth(month, -11), month)

  return (
    <section className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">Usługi i koszty</h2>
          <p className="max-w-2xl text-xs text-muted-foreground">
            Gdzie projekt ma domenę, serwer, bazę czy tokeny i ile to kosztuje. To podgląd: do kosztów firmy i wyniku
            projektu wchodzi faktura z Zakupów, więc nic nie liczy się dwa razy.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'missing' })}>
            <MessageSquarePlus className="mr-1 h-4 w-4" /> Zgłoś, czego brakuje
          </Button>
          {canEdit && (
            <>
              <input
                ref={fileRef}
                type="file"
                multiple
                className="hidden"
                aria-label="Pliki projektu"
                onChange={e => {
                  const list = e.target.files
                  if (list?.length) void addFiles(list).finally(() => fileRef.current && (fileRef.current.value = ''))
                }}
              />
              <Button size="sm" variant="outline" disabled={busy === 'files'} onClick={() => fileRef.current?.click()}>
                {busy === 'files' ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : (
                  <Paperclip className="mr-1 h-4 w-4" />
                )}
                Dodaj plik
              </Button>
              <Button size="sm" onClick={() => setDialog({ kind: 'service', service: null })}>
                <Plus className="mr-1 h-4 w-4" /> Dodaj usługę
              </Button>
            </>
          )}
        </div>
      </div>

      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : !data ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
        </p>
      ) : services.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          Brak usług. „Dodaj usługę” zapisuje, gdzie jest np. domena albo serwer. Koszt wpiszesz ręcznie, jako stałą
          kwotę albo pobierze się sam z portalu (Vercel, GitHub, Amazon AWS, OpenAI, Claude, DigitalOcean).
        </p>
      ) : (
        <>
          <div className="flex items-center gap-1">
            <Button
              size="icon"
              variant="ghost"
              aria-label="Poprzedni miesiąc"
              onClick={() => setMonth(m => shiftMonth(m, -1))}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="min-w-36 text-center text-sm font-medium">{monthLabel(month)}</span>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Następny miesiąc"
              disabled={month >= now}
              onClick={() => setMonth(m => shiftMonth(m, 1))}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <Tile label="W tym miesiącu" value={money(cur.total)} missing={cur.missing} />
            <Tile label="Miesiąc wcześniej" value={money(prev.total)} missing={prev.missing} />
            <Tile label="Ostatnie 12 miesięcy" value={money(year.total)} missing={year.missing} />
            <Tile
              label="Zużycie w miesiącu"
              value={usage.length ? usage.map(u => `${quantity(u.quantity)} ${u.unit}`).join(' · ') : '—'}
            />
          </div>
          {paidMonths.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span>Z czego jest suma z 12 miesięcy:</span>
              {paidMonths.map(p => (
                <button
                  key={p.month}
                  type="button"
                  aria-pressed={p.month === month}
                  className="rounded-full border px-2 py-0.5 tabular-nums hover:bg-muted aria-pressed:border-primary aria-pressed:text-foreground"
                  onClick={() => setMonth(p.month)}
                >
                  <span>{monthLabel(p.month)}</span> <span className="font-medium">{money(p.total)}</span>
                </button>
              ))}
            </div>
          )}

          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Usługa</th>
                  <th className="px-3 py-2 font-medium">Gdzie</th>
                  <th className="px-3 py-2 text-right font-medium">Koszt</th>
                  <th className="px-3 py-2 text-right font-medium">Zużycie</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {services.map(s => {
                  const c = costs.find(x => x.service_id === s.id && x.month === month) ?? null
                  const link = s.panel_url ?? providerDef(s.provider).panel
                  const days = s.renewal_date && s.status === 'active' ? daysTo(s.renewal_date) : null
                  const expanded = open === s.id
                  const linked = invoices.filter(i => i.service_id === s.id && i.month === month)
                  return (
                    <Fragment key={s.id}>
                      <tr className="border-t align-top">
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            className="flex items-center gap-1 text-left font-medium hover:underline"
                            aria-expanded={expanded}
                            onClick={() => setOpen(expanded ? null : s.id)}
                          >
                            <ChevronDown
                              className={`h-4 w-4 shrink-0 transition-transform ${expanded ? '' : '-rotate-90'}`}
                            />
                            {s.name}
                          </button>
                          <div className="flex flex-wrap items-center gap-1 pl-5 text-xs text-muted-foreground">
                            {SERVICE_CATEGORIES[s.category]}
                            {s.status === 'ended' && <Badge variant="outline">zakończona</Badge>}
                            {days !== null && days <= 30 && (
                              <Badge variant={days < 0 ? 'destructive' : 'secondary'}>
                                {days < 0
                                  ? 'odnowienie minęło'
                                  : days === 0
                                    ? 'odnowienie dziś'
                                    : `odnowienie za ${days} dni`}
                              </Badge>
                            )}
                          </div>
                          {s.last_sync_error && (
                            <p className="max-w-sm pl-5 text-xs text-destructive">{s.last_sync_error}</p>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {link ? (
                            <a
                              href={link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-primary hover:underline"
                            >
                              {providerDef(s.provider).label} <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            providerDef(s.provider).label
                          )}
                          {s.account_login && <div className="text-xs text-muted-foreground">{s.account_login}</div>}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                          <CostText cost={c} />
                          <div className="text-xs text-muted-foreground">
                            {c && c.source === 'manual'
                              ? 'wpisane ręcznie'
                              : COST_MODE_LABEL[s.cost_mode].toLowerCase()}
                          </div>
                          {linked.map(i => (
                            <InvoiceLink key={i.invoice_id} invoice={i} />
                          ))}
                          {!linked.length && !!c?.amount && month < now && (
                            <div className="text-xs text-amber-700 dark:text-amber-400">brak faktury</div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                          {c?.usage_quantity ? `${quantity(c.usage_quantity)} ${c.usage_unit ?? ''}` : '—'}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right">
                          {canEdit && (
                            <>
                              {s.cost_mode === 'auto' && s.status === 'active' && (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7"
                                  title="Pobierz teraz"
                                  aria-label={`Pobierz teraz: ${s.name}`}
                                  disabled={busy === s.id}
                                  onClick={() =>
                                    run(s.id, async () => {
                                      try {
                                        await api(`/api/projects/${projectId}/services/${s.id}/sync`, {
                                          method: 'POST',
                                        })
                                        toast.success('Pobrano koszty')
                                      } finally {
                                        await load()
                                      }
                                    })
                                  }
                                >
                                  <RefreshCw className={`h-4 w-4 ${busy === s.id ? 'animate-spin' : ''}`} />
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setDialog({ kind: 'cost', service: s, month })}
                              >
                                {c ? 'Zmień koszt' : 'Wpisz koszt'}
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="ml-1"
                                onClick={() => setDialog({ kind: 'invoice', service: s, month })}
                              >
                                Połącz z fakturą
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7"
                                title="Popraw"
                                aria-label={`Popraw: ${s.name}`}
                                onClick={() => setDialog({ kind: 'service', service: s })}
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7"
                                title="Usuń"
                                aria-label={`Usuń: ${s.name}`}
                                disabled={busy === s.id}
                                onClick={() => {
                                  if (!window.confirm(`Usunąć „${s.name}” razem z historią kosztów i kluczami?`)) return
                                  void run(s.id, async () => {
                                    await api(`/api/projects/${projectId}/services/${s.id}`, { method: 'DELETE' })
                                    toast.success('Usunięto usługę')
                                    await load()
                                  })
                                }}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </>
                          )}
                        </td>
                      </tr>
                      {expanded && (
                        <tr className="border-t bg-muted/20">
                          <td colSpan={5} className="px-4 py-3">
                            <ServiceDetails
                              projectId={projectId}
                              service={s}
                              costs={costs.filter(x => x.service_id === s.id)}
                              invoices={invoices.filter(x => x.service_id === s.id)}
                              secrets={data.secrets?.filter(x => x.service_id === s.id) ?? null}
                              canEdit={canEdit}
                              onAddSecret={() => setDialog({ kind: 'secret', service: s })}
                              onChanged={load}
                              onInvoices={onInvoices}
                            />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {dialog?.kind === 'service' && (
        <ServiceDialog
          projectId={projectId}
          service={dialog.service}
          canManageKeys={!!data?.secrets}
          onClose={() => setDialog(null)}
          onSaved={load}
        />
      )}
      {dialog?.kind === 'cost' && (
        <CostDialog
          projectId={projectId}
          service={dialog.service}
          month={dialog.month}
          cost={costs.find(x => x.service_id === dialog.service.id && x.month === dialog.month) ?? null}
          onClose={() => setDialog(null)}
          onSaved={load}
        />
      )}
      {dialog?.kind === 'invoice' && (
        <InvoiceSplitDialog
          companyId={companyId}
          serviceId={dialog.service.id}
          month={dialog.month}
          onClose={() => setDialog(null)}
          onSaved={async () => {
            await load()
            onInvoices()
          }}
        />
      )}
      {dialog?.kind === 'secret' && (
        <SecretDialog projectId={projectId} service={dialog.service} onClose={() => setDialog(null)} onSaved={load} />
      )}
      {dialog?.kind === 'missing' && (
        <MissingDialog companyId={companyId} email={currentUser?.email ?? ''} onClose={() => setDialog(null)} />
      )}
    </section>
  )
}

function Tile({ label, value, missing = 0 }: { label: string; value: string; missing?: number }) {
  return (
    <div className="rounded-lg border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-semibold tabular-nums">{value}</div>
      {missing > 0 && (
        <div className="text-xs text-amber-700 dark:text-amber-400">bez {missing} kwot, czekają na kurs</div>
      )}
    </div>
  )
}

function CostText({ cost }: { cost: ServiceCost | null }) {
  if (!cost) return <>—</>
  const home = homeAmount(cost)
  const original = money(cost.amount, cost.currency)
  if (home === null) return <>{original}</>
  return <span title={home === cost.amount ? undefined : original}>{money(home)}</span>
}

function InvoiceLink({ invoice }: { invoice: ServiceInvoice }) {
  return (
    <div className="text-xs">
      <Link href={`/ksef/${invoice.invoice_id}?from=invoices`} className="text-primary hover:underline">
        {invoice.number ?? 'faktura'}
      </Link>{' '}
      <span className="text-muted-foreground" title={invoice.split ? 'Część faktury w tym projekcie' : undefined}>
        {money(invoice.net)} netto
      </span>
    </div>
  )
}

function ServiceDetails({
  projectId,
  service,
  costs,
  invoices,
  secrets,
  canEdit,
  onAddSecret,
  onChanged,
  onInvoices,
}: {
  projectId: string
  service: ServiceView
  costs: ServiceCost[]
  invoices: ServiceInvoice[]
  secrets: SecretView[] | null
  canEdit: boolean
  onAddSecret: () => void
  onChanged: () => Promise<void>
  onInvoices: () => void
}) {
  const [shown, setShown] = useState<Record<string, string>>({})
  const base = `/api/projects/${projectId}/services/${service.id}`
  const guard = async (work: () => Promise<void>) => {
    try {
      await work()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const history = [...costs].sort((a, b) => b.month.localeCompare(a.month))
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-2">
        <h3 className="text-sm font-medium">Koszty po miesiącach</h3>
        {history.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nie ma jeszcze kosztów.</p>
        ) : (
          <ul className="max-h-64 divide-y overflow-y-auto text-sm">
            {history.map(c => (
              <li key={c.month} className="flex items-center gap-2 py-1.5">
                <span className="w-32 shrink-0">{monthLabel(c.month)}</span>
                <span className="flex-1 text-xs text-muted-foreground">
                  {[
                    c.currency !== 'UAH' && money(c.amount, c.currency),
                    c.usage_quantity && `${quantity(c.usage_quantity)} ${c.usage_unit ?? ''}`,
                    c.source === 'manual' && 'ręcznie',
                    c.note,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                <span className="tabular-nums">
                  <CostText cost={c} />
                </span>
                {canEdit && c.source === 'manual' && (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    title="Usuń koszt"
                    aria-label={`Usuń koszt: ${monthLabel(c.month)}`}
                    onClick={() =>
                      guard(async () => {
                        await api(`${base}/costs?month=${c.month}`, { method: 'DELETE' })
                        await onChanged()
                      })
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {invoices.length > 0 && (
          <>
            <h3 className="text-sm font-medium">Faktury</h3>
            <ul className="divide-y text-sm">
              {[...invoices]
                .sort((a, b) => b.month.localeCompare(a.month))
                .map(i => (
                  <li key={`${i.invoice_id}:${i.month}`} className="flex items-center gap-2 py-1.5">
                    <span className="w-32 shrink-0">{monthLabel(i.month)}</span>
                    <span className="flex-1">
                      <InvoiceLink invoice={i} />
                    </span>
                    {canEdit && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Odłącz fakturę: ${i.number ?? monthLabel(i.month)}`}
                        onClick={() => {
                          if (
                            !window.confirm(
                              'Odłączyć fakturę? Zniknie też jej podział na projekty, a faktura wróci do kosztów ogólnych firmy.',
                            )
                          )
                            return
                          void guard(async () => {
                            await api(`/api/projects/invoice-split?invoice_id=${i.invoice_id}`, { method: 'DELETE' })
                            toast.success('Odłączono fakturę')
                            await onChanged()
                            onInvoices()
                          })
                        }}
                      >
                        Odłącz
                      </Button>
                    )}
                  </li>
                ))}
            </ul>
          </>
        )}
        {service.last_sync_at && (
          <p className="text-xs text-muted-foreground">Ostatnie pobieranie: {dateTime(service.last_sync_at)}</p>
        )}
        {service.renewal_date && <p className="text-xs text-muted-foreground">Odnowienie: {service.renewal_date}</p>}
        {service.notes && <p className="whitespace-pre-line text-sm">{service.notes}</p>}
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1 text-sm font-medium">
            <KeyRound className="h-4 w-4" /> Klucze i hasła
          </h3>
          {secrets && canEdit && (
            <Button size="sm" variant="outline" onClick={onAddSecret}>
              <Plus className="mr-1 h-4 w-4" /> Dodaj klucz
            </Button>
          )}
        </div>
        {!secrets ? (
          <p className="text-xs text-muted-foreground">Klucze widzi tylko właściciel i administrator firmy.</p>
        ) : secrets.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nie ma zapisanych kluczy.</p>
        ) : (
          <ul className="divide-y text-sm">
            {secrets.map(k => (
              <li key={k.id} className="space-y-1 py-1.5">
                <div className="flex items-center gap-1">
                  <span className="flex-1">{k.label}</span>
                  {shown[k.id] === undefined ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        guard(async () => {
                          const r = await api<{ value: string }>(`${base}/secrets/${k.id}`, { method: 'POST' })
                          setShown(p => ({ ...p, [k.id]: r.value }))
                        })
                      }
                    >
                      <Eye className="mr-1 h-4 w-4" /> Pokaż
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        guard(async () => {
                          await navigator.clipboard.writeText(shown[k.id])
                          toast.success('Skopiowano')
                        })
                      }
                    >
                      <Copy className="mr-1 h-4 w-4" /> Kopiuj
                    </Button>
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    title="Usuń klucz"
                    aria-label={`Usuń klucz: ${k.label}`}
                    onClick={() => {
                      if (!window.confirm(`Usunąć klucz „${k.label}”? Nie da się go odzyskać.`)) return
                      void guard(async () => {
                        await api(`${base}/secrets/${k.id}`, { method: 'DELETE' })
                        await onChanged()
                      })
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
                {shown[k.id] !== undefined && (
                  <pre className="whitespace-pre-wrap break-all rounded bg-muted p-2 text-xs">{shown[k.id]}</pre>
                )}
                {k.last_shown_at && (
                  <div className="text-xs text-muted-foreground">ostatnio pokazany {dateTime(k.last_shown_at)}</div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
