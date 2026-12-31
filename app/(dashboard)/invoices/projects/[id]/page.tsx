'use client'

import { createEditGuard, handleEditConflict, type EditGuard } from '@/lib/edit-conflict'
import { use, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Copy, FileBarChart, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react'
import { recordCompany, useFollowCompany } from '@/lib/use-follow-company'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { api } from '@/lib/http/client'
import { money, paymentBadge } from '@/components/invoicing/invoice-payments-panel'
import { ProjectForm, projectToForm } from '@/components/invoicing/project-form'
import { projectStatusLabel } from '@/components/invoicing/projects-list'
import { useModuleEnabled, useSiteWorkersVisible } from '@/lib/use-company-access'
import { ProjectContracts } from '@/components/invoicing/project-contracts'
import { SiteJournal } from '@/components/site-workers/site-journal'
import { ProjectExpenses, type ProjectExpenseRow } from '@/components/invoicing/project-expenses'
import { ProjectBudget } from '@/components/invoicing/project-budget'
import { ProjectMap } from '@/components/invoicing/project-map'
import { ProjectDiary } from '@/components/construction/project-diary'
import { ProjectServices } from '@/components/it-projects/project-services'
import { ProjectParts } from '@/components/projects/project-parts'
import { ProjectDocuments } from '@/components/projects/project-documents'
import { projectCountryLabel } from '@/lib/invoicing/project-kinds'
import { DIARY_T, REPORT_T } from '@/lib/construction/texts'
import { Label } from '@/components/ui/label'
import { BUDGET_T } from '@/lib/invoicing/project-budget-texts'
import { WZ_T } from '@/lib/purchases/wz-texts'

interface Summary {
  gross: number
  retention: number
  paid: number
  remainingNow: number
  retentionHeld: number
  remaining: number
  retentionWithheld: boolean
}
interface Inv {
  source: 'app' | 'ksef'
  id: string
  number: string | null
  buyer_name: string | null
  buyer_nip: string | null
  issue_date: string | null
  currency: string
  payment_status: string
  retention_due_date: string | null
  effective_due_date?: string | null
  overdue_amount?: number
  summary: Summary
}
interface Data {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  project: any
  parent?: { id: string; name: string } | null
  invoices: Inv[]
  totals: {
    count: number
    gross: number
    paid: number
    remainingNow: number
    retention: number
    retentionHeld: number
    remaining: number
    overdue: number
    overdueCount: number
  }
  available: Inv[]
  costs: Cost[]
  costTotals: { count: number; net: number; gross: number; unpaid: number }
  expenses?: ProjectExpenseRow[]
  expenseTotals?: { count: number; total: number }
  journal?: { laborEstimate: number; receipts: number; hours: number } | null
  /** Materiał z WZ od dostawców bez faktury (szacunek, poza kosztami) */
  wzPending?: { net: number; lines: number; unpriced: number } | null
}
interface Cost {
  id: string
  invoice_number: string | null
  seller_name: string | null
  seller_nip: string | null
  issue_date: string | null
  net_amount: number
  gross_amount: number
  payment_status: string | null
  split?: boolean
  lines?: string[]
}

const invLink = (i: Inv) => (i.source === 'app' ? `/invoices/sales/${i.id}` : `/ksef/${i.id}?from=invoices`)
const key = (i: Inv) => `${i.source}:${i.id}`

export default function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Zmiana firmy w nagłówku zamyka kartę poprzedniej firmy
  const { mismatch } = useFollowCompany(recordCompany(data?.project), '/invoices?tab=projects')
  const [editing, setEditing] = useState(false)
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)
  // Po zmianie nazwy albo kosztów na tej stronie sekcja miejsc wczytuje się ponownie
  const partsKey = `${data?.project?.name}:${data?.costs?.length}`
  const [docsKey, setDocsKey] = useState(0)
  const [dup, setDup] = useState<{ name: string; start: string; budget: boolean } | null>(null)
  const retentionOn = useModuleEnabled(data?.project?.company_id, 'retention')
  const siteWorkersOn = useSiteWorkersVisible(data?.project?.company_id)

  // „Ktoś zmienił to w międzyczasie”: liczymy od wczytania projektu
  const guard = useRef<EditGuard>(createEditGuard('projects', id))
  const load = useCallback(async () => {
    try {
      const fresh = await api<Data>(`/api/projects/${id}`)
      guard.current.reset()
      setData(fresh)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [id])
  useEffect(() => {
    load()
  }, [load])

  const available = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return (data?.available ?? []).filter(
      i => !q || [i.number, i.buyer_name, i.buyer_nip].some(v => (v ?? '').toLowerCase().includes(q)),
    )
  }, [data, filter])

  const changeInvoices = async (body: object, ok: string) => {
    setBusy(true)
    try {
      await api(`/api/projects/${id}`, { method: 'PUT', body: JSON.stringify(body) })
      toast.success(ok)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Przełączam firmę…</p>
  if (error) return <div className="p-6 text-destructive">{error}</div>
  if (!data) {
    return (
      <div className="flex items-center gap-2 p-6 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
      </div>
    )
  }
  const p = data.project
  const t = data.totals
  const ct = data.costTotals ?? { count: 0, net: 0, gross: 0, unpaid: 0 }
  const jr = data.journal ?? null
  const offBooks = !!p.off_books
  const expenses = data.expenses ?? []
  const et = data.expenseTotals ?? { count: 0, total: 0 }
  // Do kosztów wchodzą tylko rachunki z dziennika; robocizna z godzin jest szacunkowa (oficjalnie: Kadry / faktura podwykonawcy)
  const journalCost = jr ? jr.receipts : 0

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 pt-2 pb-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Button variant="ghost" size="sm" asChild>
            <Link aria-label="Wstecz" href="/invoices?tab=projects">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-2xl font-bold">{p.name}</h1>
            <p className="text-sm text-muted-foreground">
              {[p.buyer_name, p.buyer_nip && `NIP ${p.buyer_nip}`, p.contract_number && `umowa ${p.contract_number}`]
                .filter(Boolean)
                .join(' · ') || (offBooks ? 'Projekt prywatny, poza księgami firmy' : 'Bez danych zamawiającego')}
            </p>
            <div className="mt-1 flex flex-wrap gap-2">
              <Badge variant="outline">{projectStatusLabel(p.status, retentionOn)}</Badge>
              {p.parent_id && (
                <Link href={`/invoices/projects/${p.parent_id}`} className="text-sm text-primary hover:underline">
                  Część projektu: {data.parent?.name ?? 'otwórz'}
                </Link>
              )}
              {offBooks && (
                <Badge className="bg-violet-500/15 text-violet-700 hover:bg-violet-500/15 dark:text-violet-300">
                  poza księgami
                </Badge>
              )}
              {p.end_date && <Badge variant="secondary">zakończenie {p.end_date}</Badge>}
              {retentionOn && p.retention_due_date && (
                <Badge variant="secondary">zwrot kaucji {p.retention_due_date}</Badge>
              )}
              {retentionOn && p.retention_percent && <Badge variant="secondary">kaucja {p.retention_percent}%</Badge>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setEditing(e => !e)}>
            <Pencil className="mr-2 h-4 w-4" /> Edytuj
          </Button>
          <Button variant="outline" asChild>
            <Link href={`/zestawienie-projektu/${id}`} target="_blank">
              <FileBarChart className="mr-2 h-4 w-4" /> {REPORT_T.button}
            </Link>
          </Button>
          <Button
            variant="outline"
            onClick={() => setDup({ name: `${p.name} ${BUDGET_T.copySuffix}`, start: '', budget: true })}
          >
            <Copy className="mr-2 h-4 w-4" /> {BUDGET_T.duplicate}
          </Button>
          <Button
            variant="ghost"
            onClick={async () => {
              if (
                !window.confirm(
                  'Usunąć projekt? Faktury zostaną, tylko odłączone od projektu. Miejsca z tego projektu zostaną jako osobne projekty.',
                )
              )
                return
              try {
                await api(`/api/projects/${id}`, { method: 'DELETE' })
                router.push('/invoices?tab=projects')
              } catch (e) {
                toast.error((e as Error).message)
              }
            }}
          >
            <Trash2 className="mr-2 h-4 w-4" /> Usuń
          </Button>
        </div>
      </div>

      {editing && (
        <div className="rounded-lg border p-4">
          <ProjectForm
            projectId={id}
            initial={projectToForm(p)}
            companyId={p.company_id}
            onCancel={() => setEditing(false)}
            onSubmit={async v => {
              const save = async (): Promise<void> => {
                try {
                  await api(`/api/projects/${id}`, {
                    method: 'PUT',
                    headers: guard.current.headers(),
                    body: JSON.stringify(v),
                  })
                  toast.success('Zapisano projekt')
                  setEditing(false)
                  await load()
                } catch (e) {
                  if (!handleEditConflict(e, { guard: guard.current, onForce: () => void save() }))
                    toast.error((e as Error).message)
                }
              }
              await save()
            }}
          />
        </div>
      )}

      {p.site_address && (
        <ProjectMap address={p.country ? `${p.site_address}, ${projectCountryLabel(p.country)}` : p.site_address} />
      )}

      {!p.parent_id && !offBooks && (
        <ProjectParts key={partsKey} projectId={id} companyId={p.company_id} onChanged={load} />
      )}

      <ProjectServices
        projectId={id}
        companyId={p.company_id}
        isIt={p.kind === 'it'}
        onFileAdded={() => {
          setDocsKey(k => k + 1)
          void load()
        }}
        onInvoices={() => void load()}
      />

      <ProjectDocuments projectId={id} refreshKey={docsKey} />

      <ProjectBudget projectId={id} refreshKey={`${t.count}:${t.gross}:${ct.count}:${ct.net}:${et.total}`} />

      {p.kind !== 'it' && <ProjectDiary projectId={id} />}

      {offBooks && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat
            label="Wydano razem"
            value={money(et.total + ct.gross + journalCost)}
            tone="primary"
            hint={`${et.count} wydatków bez faktur${ct.count ? ` + ${ct.count} faktur` : ''}`}
          />
          {(['cash', 'transfer', 'card'] as const).map(m => {
            const sum = expenses.filter(e => e.payment_method === m).reduce((s, e) => s + Number(e.amount), 0)
            return sum > 0 ? (
              <Stat
                key={m}
                label={m === 'cash' ? 'Gotówką' : m === 'transfer' ? 'Przelewem' : 'Kartą'}
                value={money(sum)}
              />
            ) : null
          })}
        </div>
      )}

      {offBooks && <ProjectExpenses projectId={id} expenses={expenses} total={et.total} onChanged={load} />}

      {(!offBooks || t.count > 0) && (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Faktury</th>
                <th className="px-3 py-2 text-right font-medium">Brutto</th>
                <th className="px-3 py-2 text-right font-medium">Koszty brutto</th>
                <th className="px-3 py-2 text-right font-medium">Do zapłaty</th>
                <th className="px-3 py-2 text-right font-medium">Zaległe płatności</th>
                {retentionOn && <th className="px-3 py-2 text-right font-medium">Kaucja do zwrotu</th>}
                {retentionOn && <th className="px-3 py-2 font-medium">Zwrot kaucji</th>}
              </tr>
            </thead>
            <tbody>
              <tr className="border-t">
                <td className="px-3 py-2">{t.count}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(t.gross)}</td>
                <td
                  className="whitespace-nowrap px-3 py-2 text-right tabular-nums"
                  title={
                    [
                      ct.count ? `${ct.count} faktur kosztowych · netto ${money(ct.net)}` : null,
                      journalCost ? `rachunki z dziennika ${money(journalCost)}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || undefined
                  }
                >
                  {ct.count || journalCost ? money(ct.gross + journalCost) : '—'}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(t.remainingNow)}</td>
                <td
                  className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${t.overdue > 0 ? 'font-medium text-destructive' : ''}`}
                  title={t.overdueCount ? `${t.overdueCount} faktur po terminie` : undefined}
                >
                  {money(t.overdue)}
                </td>
                {retentionOn && (
                  <td
                    className="whitespace-nowrap px-3 py-2 text-right tabular-nums"
                    title={t.retention > 0 ? `z ${money(t.retention)} zatrzymanej` : 'brak kaucji'}
                  >
                    {money(t.retentionHeld)}
                  </td>
                )}
                {retentionOn && <td className="whitespace-nowrap px-3 py-2">{p.retention_due_date ?? '—'}</td>}
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {!offBooks && (
        <ProjectContracts projectId={id} companyId={p.company_id} endDate={p.end_date ?? null} onChanged={load} />
      )}

      {(!offBooks || data.invoices.length > 0) && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Faktury w projekcie</h2>
            <Button
              size="sm"
              onClick={() => {
                setPicked(new Set())
                setFilter(p.buyer_nip ?? '')
                setPicking(true)
              }}
            >
              <Plus className="mr-1 h-4 w-4" /> Dołącz faktury
            </Button>
          </div>
          {data.invoices.length === 0 ? (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              Brak faktur. Dołącz faktury sprzedaży wystawione w aplikacji albo pobrane z KSeF.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Numer</th>
                    <th className="px-3 py-2 font-medium">Data</th>
                    <th className="px-3 py-2 font-medium">Termin</th>
                    <th className="px-3 py-2 text-right font-medium">Brutto</th>
                    <th className="px-3 py-2 text-right font-medium">Zapłacono</th>
                    {retentionOn && <th className="px-3 py-2 text-right font-medium">Kaucja</th>}
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.invoices.map(i => {
                    const b = paymentBadge(i.payment_status, i.summary)
                    return (
                      <tr key={key(i)} className="border-t">
                        <td className="px-3 py-2">
                          <Link href={invLink(i)} className="font-medium text-primary hover:underline">
                            {i.number ?? 'bez numeru'}
                          </Link>
                          {i.source === 'ksef' && <span className="ml-1 text-xs text-muted-foreground">KSeF</span>}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">{i.issue_date}</td>
                        <td className="whitespace-nowrap px-3 py-2">
                          {i.effective_due_date ?? '—'}
                          {(i.overdue_amount ?? 0) > 0 && (
                            <span className="ml-1 text-xs font-medium text-destructive">
                              zaległe {money(i.overdue_amount!, i.currency)}
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                          {money(i.summary.gross, i.currency)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                          {money(i.summary.paid, i.currency)}
                        </td>
                        {retentionOn && (
                          <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                            {i.summary.retention > 0 ? money(i.summary.retentionHeld, i.currency) : '—'}
                          </td>
                        )}
                        <td className="px-3 py-2">
                          <span
                            className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${b.className}`}
                          >
                            {b.label}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right">
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            title="Odłącz od projektu"
                            disabled={busy}
                            onClick={() =>
                              changeInvoices({ remove: [{ source: i.source, id: i.id }] }, 'Odłączono fakturę')
                            }
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {retentionOn
              ? 'Wpłaty (także częściowe), kaucję i protokół przerobowy dodajesz w karcie każdej faktury. Faktura dołączona do projektu z ustawionym procentem kaucji dostaje kaucję wyliczoną automatycznie.'
              : 'Wpłaty (także częściowe) i protokół przerobowy dodajesz w karcie każdej faktury.'}
          </p>
        </div>
      )}

      {(!offBooks || data.costs.length > 0) && (
        <div className="space-y-3">
          <h2 className="font-semibold">{offBooks ? 'Faktury kosztowe' : 'Koszty projektu'}</h2>
          {data.costs.length === 0 ? (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              Brak kosztów. Fakturę zakupową przypiszesz do projektu na liście Zakupy albo w jej podglądzie. Bez
              projektu zostaje kosztem ogólnym.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Numer</th>
                    <th className="px-3 py-2 font-medium">Data</th>
                    <th className="px-3 py-2 font-medium">Sprzedawca</th>
                    <th className="px-3 py-2 text-right font-medium">Netto</th>
                    <th className="px-3 py-2 text-right font-medium">Brutto</th>
                    <th className="px-3 py-2 font-medium">Płatność</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.costs.map(c => (
                    <tr key={c.id + (c.split ? ':split' : '')} className="border-t">
                      <td className="px-3 py-2">
                        <Link href={`/ksef/${c.id}?from=invoices`} className="font-medium text-primary hover:underline">
                          {c.invoice_number ?? 'bez numeru'}
                        </Link>
                        {c.split && (
                          <div
                            className="mt-0.5 line-clamp-2 max-w-[18rem] text-xs text-muted-foreground"
                            title={c.lines?.join('\n')}
                          >
                            <span className="font-medium">Część faktury:</span>{' '}
                            {c.lines?.length === 1
                              ? c.lines[0]
                              : `${c.lines?.length ?? 0} poz. — ${c.lines?.join(', ')}`}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">{c.issue_date}</td>
                      <td className="max-w-[16rem] px-3 py-2">
                        <div className="truncate" title={c.seller_name ?? undefined}>
                          {c.seller_name ?? '—'}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(c.net_amount)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(c.gross_amount)}</td>
                      <td className="px-3 py-2">
                        <span
                          className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${
                            c.payment_status === 'paid'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {c.payment_status === 'paid' ? 'zapłacona' : 'do zapłaty'}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        {!c.split && (
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            title="Odłącz (zostanie kosztem ogólnym)"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true)
                              try {
                                await api(`/api/ksef/inbox/${c.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ project_id: null }),
                                })
                                toast.success('Koszt przeniesiony do kosztów ogólnych')
                                await load()
                              } catch (e) {
                                toast.error((e as Error).message)
                              } finally {
                                setBusy(false)
                              }
                            }}
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {!offBooks && data.wzPending && data.wzPending.lines > 0 && (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-dashed p-4 text-sm">
          <div>
            <div className="font-medium">{WZ_T.accrualTitle}</div>
            <p className="mt-0.5 max-w-2xl text-xs text-muted-foreground">{WZ_T.accrualDesc}</p>
            <Link href="/invoices/wz-od-dostawcow?status=open" className="text-xs text-primary hover:underline">
              {WZ_T.pageTitle}
            </Link>
          </div>
          <div className="text-right">
            <div className="text-lg font-semibold tabular-nums">{money(data.wzPending.net)} netto</div>
            <div className="text-xs text-muted-foreground">
              {data.wzPending.lines} poz.
              {data.wzPending.unpriced ? ` · ${WZ_T.accrualUnpriced(data.wzPending.unpriced)}` : ''}
            </div>
          </div>
        </div>
      )}

      {!offBooks && expenses.length > 0 && (
        <ProjectExpenses projectId={id} expenses={expenses} total={et.total} onChanged={load} />
      )}

      {siteWorkersOn && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{DIARY_T.workersJournal}</h2>
            <Link href="/invoices/projects/pracownicy" className="text-sm text-primary hover:underline">
              Pracownicy na budowach
            </Link>
          </div>
          <SiteJournal companyId={p.company_id} projectId={p.id} />
        </div>
      )}

      {!offBooks && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="Zapłacono" value={money(t.paid)} />
          <Stat
            label="Wynik (sprzedaż − koszty, brutto)"
            value={money(t.gross - ct.gross - journalCost - et.total)}
            hint={ct.unpaid > 0 ? `koszty do zapłaty: ${money(ct.unpaid)}` : undefined}
          />
          {jr && jr.hours > 0 && (
            <Stat
              label="Robocizna z dziennika (szacunkowo)"
              value={money(jr.laborEstimate)}
              hint={`${jr.hours} h zaakceptowanych × stawki. Nieoficjalnie – nie wchodzi do kosztów; oficjalne kwoty ustalają Kadry albo faktura podwykonawcy.`}
            />
          )}
        </div>
      )}

      <Dialog open={!!dup} onOpenChange={o => !o && setDup(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{BUDGET_T.duplicateDialog}</DialogTitle>
            <DialogDescription>{BUDGET_T.duplicateDesc}</DialogDescription>
          </DialogHeader>
          {dup && (
            <div className="grid gap-3">
              <div className="grid gap-1">
                <Label>{BUDGET_T.duplicateName}</Label>
                <Input
                  aria-label={BUDGET_T.duplicateName}
                  value={dup.name}
                  onChange={e => setDup({ ...dup, name: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label>{BUDGET_T.duplicateStart}</Label>
                <Input
                  aria-label={BUDGET_T.duplicateStart}
                  type="date"
                  value={dup.start}
                  onChange={e => setDup({ ...dup, start: e.target.value })}
                />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={dup.budget} onCheckedChange={v => setDup({ ...dup, budget: v === true })} />{' '}
                {BUDGET_T.duplicateBudget}
              </label>
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDup(null)}>
              {BUDGET_T.cancel}
            </Button>
            <Button
              disabled={busy || !dup?.name.trim()}
              onClick={async () => {
                if (!dup) return
                setBusy(true)
                try {
                  const r = await api<{ project: { id: string } }>(`/api/projects/${id}/duplicate`, {
                    method: 'POST',
                    body: JSON.stringify({ name: dup.name, start_date: dup.start || null, with_budget: dup.budget }),
                  })
                  toast.success(BUDGET_T.duplicated)
                  setDup(null)
                  router.push(`/invoices/projects/${r.project.id}`)
                } catch (e) {
                  toast.error((e as Error).message)
                } finally {
                  setBusy(false)
                }
              }}
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {BUDGET_T.duplicateDo}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={picking} onOpenChange={setPicking}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Dołącz faktury do projektu</DialogTitle>
            <DialogDescription>
              Wystawione faktury sprzedaży, które nie należą jeszcze do żadnego projektu.
            </DialogDescription>
          </DialogHeader>
          <Input
            placeholder="Szukaj po numerze, nazwie lub NIP"
            value={filter}
            onChange={e => setFilter(e.target.value)}
          />
          {available.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Brak faktur do dołączenia.</p>
          ) : (
            <ul className="max-h-[50vh] divide-y overflow-y-auto rounded-md border text-sm">
              {available.map(i => (
                <li key={key(i)}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-muted/40">
                    <Checkbox
                      checked={picked.has(key(i))}
                      onCheckedChange={v =>
                        setPicked(prev => {
                          const n = new Set(prev)
                          if (v) n.add(key(i))
                          else n.delete(key(i))
                          return n
                        })
                      }
                    />
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{i.number ?? 'bez numeru'}</span>
                      {i.source === 'ksef' && <span className="ml-1 text-xs text-muted-foreground">KSeF</span>}
                      <span className="block truncate text-xs text-muted-foreground">
                        {i.issue_date} · {i.buyer_name ?? '—'}
                        {i.buyer_nip ? ` · ${i.buyer_nip}` : ''}
                      </span>
                    </span>
                    <span className="whitespace-nowrap tabular-nums">{money(i.summary.gross, i.currency)}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPicking(false)}>
              Anuluj
            </Button>
            <Button
              disabled={!picked.size || busy}
              onClick={async () => {
                const add = [...picked].map(k => {
                  const [source, iid] = k.split(':')
                  return { source, id: iid }
                })
                await changeInvoices({ add }, `Dołączono ${add.length} faktur(y)`)
                setPicking(false)
              }}
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Dołącz ({picked.size})
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string
  value: string
  hint?: string
  tone?: 'primary' | 'danger'
}) {
  const box =
    tone === 'danger'
      ? 'border-destructive/40 bg-destructive/5'
      : tone === 'primary'
        ? 'border-primary/30 bg-primary/5'
        : ''
  return (
    <div className={`rounded-lg border p-3 ${box}`}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className={`${tone ? 'text-2xl' : 'text-lg'} font-semibold tabular-nums ${tone === 'danger' ? 'text-destructive' : ''}`}
      >
        {value}
      </p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}
