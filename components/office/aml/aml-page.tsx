'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { ExternalLink, Loader2, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { OfficeCompanyBar, useOfficeCompany } from '@/lib/office/use-office-company'
import { addMonths, sigiifStage, trainingDue, type AmlFlag, type CardStatus, type RiskLevel } from '@/lib/aml/core'
import { AML_COUNTRY, AML_T } from '@/lib/aml/texts'
import { AmlCardDialog } from './aml-card-dialog'
import { AML_PL_LAW } from '@/lib/country/ua/pl-only'
import { ProcedureCard } from './procedure-card'
import { amlApi, fmtDay, money, RiskBadge, StatusBadge } from './aml-ui'
import { todayInCountry } from '@/lib/today'

interface ClientRow {
  id: string
  name: string
  nip: string | null
  status: CardStatus
  missing: string[]
  risk: RiskLevel | null
  identified_at: string | null
  next_review_at: string | null
  registry_checked_at: string | null
  pep_checked_at: string | null
  sanctions_checked_at: string | null
  sanctions_found: boolean
  client_type: 'company' | 'person'
}
interface Report {
  id: string
  company_id: string | null
  company_name: string | null
  item_key: string | null
  tx_date: string | null
  amount: number | null
  currency: string | null
  description: string
  status: 'draft' | 'sent' | 'not_sent'
  decision_reason: string | null
  sent_at: string | null
  reference_no: string | null
  created_at: string
}
interface Settings {
  responsible_name: string | null
  responsible_role: string | null
  procedure_adopted_at: string | null
  procedure_reviewed_at: string | null
  risk_assessment_at: string | null
  whistleblowing: boolean
}
interface Training {
  id: string
  person_name: string
  trained_at: string
  topic: string | null
}
interface Overview {
  notReady?: boolean
  office: { key: string; name: string }
  clients: ClientRow[]
  reports?: Report[]
  settings?: Settings | null
  trainings?: Training[]
}
interface TxData {
  rules: { threshold: number; paymentLimit: number | null; rate: { rate: number; date: string } | null }
  clients: { company_id: string; name: string; risk: RiskLevel | null; flags: AmlFlag[] }[]
  reviews: {
    company_id: string
    item_key: string
    decision: 'ok' | 'suspicious'
    note: string | null
    reviewed_at: string
  }[]
  failed: number
}

const T = AML_T
type ReportDraft = Partial<Report> & { company_id?: string | null }

export function AmlPage() {
  const sp = useSearchParams()
  const officeState = useOfficeCompany()
  const office = officeState.office?.id ?? null
  const q = office ? `?office=${encodeURIComponent(office)}` : ''
  const [data, setData] = useState<Overview | null>(null)
  const [tab, setTab] = useState(sp?.get('tab') ?? 'clients')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'missing' | 'incomplete' | 'due' | 'high'>('all')
  const [cardFor, setCardFor] = useState<string | null>(sp?.get('klient') ?? null)
  const [report, setReport] = useState<ReportDraft | null>(null)

  const load = useCallback(async () => {
    try {
      setData(await amlApi<Overview>(`/api/office/aml${q}`))
    } catch (e) {
      toast.error((e as Error).message)
      setData({ office: { key: '', name: '' }, clients: [] })
    }
  }, [q])
  useEffect(() => {
    if (!officeState.loading) load()
  }, [load, officeState.loading])

  const clients = useMemo(() => data?.clients ?? [], [data])
  const counts = useMemo(
    () => ({
      missing: clients.filter(c => c.status === 'missing').length,
      incomplete: clients.filter(c => c.status === 'incomplete').length,
      due: clients.filter(c => c.status === 'due_soon' || c.status === 'overdue').length,
      high: clients.filter(c => c.risk === 'high').length,
    }),
    [clients],
  )
  const shown = useMemo(() => {
    const s = query.trim().toLowerCase()
    return clients.filter(c => {
      if (s && !c.name.toLowerCase().includes(s) && !(c.nip ?? '').includes(s)) return false
      if (filter === 'missing') return c.status === 'missing'
      if (filter === 'incomplete') return c.status === 'incomplete'
      if (filter === 'due') return c.status === 'due_soon' || c.status === 'overdue'
      if (filter === 'high') return c.risk === 'high'
      return true
    })
  }, [clients, query, filter])

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <ShieldCheck className="h-6 w-6" /> {T.title}
        </h1>
        <p className="text-muted-foreground">{T.intro}</p>
      </div>
      <OfficeCompanyBar state={officeState} hint={T.officeHint} />

      {!data ? (
        <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-muted-foreground" />
      ) : data.notReady ? (
        <p className="text-sm text-muted-foreground">{T.errors.load}</p>
      ) : (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="flex h-auto flex-wrap justify-start">
            <TabsTrigger value="clients">{T.tabs.clients}</TabsTrigger>
            <TabsTrigger value="tx">{T.tabs.tx}</TabsTrigger>
            <TabsTrigger value="reports">
              {T.tabs.reports}
              {(data.reports ?? []).some(r => r.status === 'draft') && (
                <span className="ml-1.5 h-2 w-2 rounded-full bg-red-500" />
              )}
            </TabsTrigger>
            <TabsTrigger value="office">{T.tabs.office}</TabsTrigger>
          </TabsList>

          <TabsContent value="clients" className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-4">
              {(['missing', 'incomplete', 'due', 'high'] as const).map(k => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFilter(filter === k ? 'all' : k)}
                  className={`rounded-lg border p-3 text-left transition hover:bg-muted/50 ${filter === k ? 'ring-2 ring-primary' : ''}`}
                >
                  <div className="text-2xl font-bold">{counts[k]}</div>
                  <div className="text-xs text-muted-foreground">{T.tiles[k]}</div>
                </button>
              ))}
            </div>
            <Input value={query} onChange={e => setQuery(e.target.value)} placeholder={T.search} className="max-w-sm" />
            {shown.length === 0 ? (
              <p className="text-sm text-muted-foreground">{T.noClients}</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="p-2">{T.col.client}</th>
                      <th className="p-2">{T.col.status}</th>
                      <th className="p-2">{T.col.risk}</th>
                      <th className="p-2">{T.col.identified}</th>
                      <th className="p-2">{T.col.review}</th>
                      <th className="p-2">{T.col.checks}</th>
                      <th className="p-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map(c => (
                      <tr key={c.id} className="border-t align-top">
                        <td className="p-2">
                          <button
                            type="button"
                            className="font-medium hover:underline"
                            onClick={() => setCardFor(c.id)}
                          >
                            {c.name}
                          </button>
                          {c.nip && <div className="text-xs text-muted-foreground">{c.nip}</div>}
                        </td>
                        <td className="p-2">
                          <StatusBadge status={c.status} />
                          {c.status === 'incomplete' && (
                            <div className="mt-1 text-xs text-muted-foreground">
                              {c.missing.map(m => T.missing[m] ?? m).join(', ')}
                            </div>
                          )}
                        </td>
                        <td className="p-2">
                          <RiskBadge level={c.risk} />
                        </td>
                        <td className="p-2">{fmtDay(c.identified_at)}</td>
                        <td className={`p-2 ${c.status === 'overdue' ? 'font-semibold text-red-600' : ''}`}>
                          {fmtDay(c.next_review_at)}
                        </td>
                        <td className="p-2 text-xs">
                          {c.client_type === 'company' ? (c.registry_checked_at ? '✓' : '✗') : '–'} /{' '}
                          {c.pep_checked_at ? '✓' : '✗'} /{' '}
                          {c.sanctions_found ? '⚠' : c.sanctions_checked_at ? '✓' : '✗'}
                        </td>
                        <td className="p-2 text-right">
                          <Button size="sm" variant="outline" onClick={() => setCardFor(c.id)}>
                            {T.openCard}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </TabsContent>

          <TabsContent value="tx">{tab === 'tx' && <TxTab q={q} office={office} onReport={setReport} />}</TabsContent>

          <TabsContent value="reports">
            <ReportsTab reports={data.reports ?? []} onEdit={setReport} />
          </TabsContent>

          <TabsContent value="office">
            <OfficeTab
              office={office}
              officeName={data.office.name}
              settings={data.settings ?? null}
              trainings={data.trainings ?? []}
              onChange={load}
            />
          </TabsContent>
        </Tabs>
      )}

      <AmlCardDialog
        office={office}
        companyId={cardFor}
        onClose={changed => {
          setCardFor(null)
          if (changed) load()
        }}
      />
      <ReportDialog
        office={office}
        draft={report}
        clients={clients}
        onClose={changed => {
          setReport(null)
          if (changed) {
            setTab('reports')
            load()
          }
        }}
      />
    </div>
  )
}

// Transakcje

function TxTab({ q, office, onReport }: { q: string; office: string | null; onReport: (d: ReportDraft) => void }) {
  const [data, setData] = useState<TxData | null>(null)
  const [showReviewed, setShowReviewed] = useState(false)
  const [notes, setNotes] = useState<Record<string, string>>({})
  const load = useCallback(async () => {
    try {
      setData(await amlApi<TxData>(`/api/office/aml/transactions${q}`))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [q])
  useEffect(() => {
    load()
  }, [load])

  const reviewed = useMemo(() => new Map((data?.reviews ?? []).map(r => [`${r.company_id}|${r.item_key}`, r])), [data])
  const act = async (company: string, flag: AmlFlag, decision: 'ok' | 'suspicious' | 'undo') => {
    try {
      await amlApi('/api/office/aml', {
        method: 'POST',
        body: JSON.stringify(
          decision === 'undo'
            ? { office, action: 'undo_review', company_id: company, item_key: flag.key }
            : {
                office,
                action: 'review_tx',
                company_id: company,
                item_key: flag.key,
                decision,
                note: notes[flag.key] ?? null,
                amount: flag.amount,
              },
        ),
      })
      if (decision === 'suspicious') {
        onReport({
          company_id: company,
          item_key: flag.key,
          tx_date: flag.date,
          amount: flag.amount,
          currency: AML_COUNTRY.homeCurrency,
          description:
            `${T.tx.kind[flag.kind]}: ${money(flag.amount)} (${flag.direction === 'in' ? T.tx.dirIn : T.tx.dirOut})${flag.counterparty ? `, ${flag.counterparty}` : ''}. ${notes[flag.key] ?? ''}`.trim(),
          status: 'draft',
        })
      }
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (!data)
    return (
      <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> {T.tx.scanning}
      </p>
    )
  const th = money(data.rules.threshold)
  const lim = data.rules.paymentLimit ? money(data.rules.paymentLimit) : '—'
  const rows = data.clients
    .map(c => ({ ...c, flags: c.flags.filter(f => showReviewed || !reviewed.has(`${c.company_id}|${f.key}`)) }))
    .filter(c => c.flags.length)
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {T.tx.intro(th, lim)} {data.rules.rate && T.tx.rate(String(data.rules.rate.rate), fmtDay(data.rules.rate.date))}
      </p>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={showReviewed} onCheckedChange={v => setShowReviewed(v === true)} /> {T.tx.showReviewed}
      </label>
      {data.failed > 0 && <p className="text-sm text-amber-700 dark:text-amber-400">{T.tx.failed(data.failed)}</p>}
      {rows.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">{T.tx.none}</p>
      ) : (
        rows.map(c => (
          <Card key={c.company_id}>
            <CardContent className="space-y-3 p-4">
              <p className="flex items-center gap-2 font-semibold">
                {c.name} <RiskBadge level={c.risk} />
              </p>
              {c.flags.map(f => {
                const r = reviewed.get(`${c.company_id}|${f.key}`)
                return (
                  <div key={f.key} className={`space-y-2 rounded-md border p-3 text-sm ${r ? 'opacity-70' : ''}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant="outline"
                        className={f.kind === 'cash_limit' ? 'border-amber-500/40' : 'border-red-500/40'}
                      >
                        {T.tx.kind[f.kind]}
                      </Badge>
                      <b>{money(f.amount)}</b>
                      <span className="text-muted-foreground">
                        {fmtDay(f.date)} · {f.direction === 'in' ? T.tx.dirIn : T.tx.dirOut}
                        {f.counterparty ? ` · ${f.counterparty}` : ''}
                        {f.moves.length > 1 ? ` · ${T.tx.items(f.moves.length)}` : ''}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">{T.tx.kindHint[f.kind]}</p>
                    <ul className="text-xs">
                      {f.moves.map(m => (
                        <li key={m.key}>
                          {fmtDay(m.date)} · {money(Math.abs(m.amount))} ·{' '}
                          {m.href ? (
                            <Link href={m.href} target="_blank" className="underline">
                              {m.label}
                            </Link>
                          ) : (
                            m.label
                          )}
                        </li>
                      ))}
                    </ul>
                    {r ? (
                      <p className="flex flex-wrap items-center gap-2 text-xs">
                        ✓ {T.tx.reviewed[r.decision]} · {fmtDay(r.reviewed_at)}
                        {r.note ? ` · ${r.note}` : ''}
                        <Button
                          size="sm"
                          variant="link"
                          className="h-auto p-0"
                          onClick={() => act(c.company_id, f, 'undo')}
                        >
                          {T.tx.undo}
                        </Button>
                      </p>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <Input
                          className="h-8 min-w-64 flex-1"
                          placeholder={T.tx.notePh}
                          value={notes[f.key] ?? ''}
                          onChange={e => setNotes(p => ({ ...p, [f.key]: e.target.value }))}
                        />
                        <Button size="sm" variant="outline" onClick={() => act(c.company_id, f, 'ok')}>
                          {T.tx.ok}
                        </Button>
                        <Button size="sm" variant="destructive" onClick={() => act(c.company_id, f, 'suspicious')}>
                          {T.tx.suspicious}
                        </Button>
                      </div>
                    )}
                  </div>
                )
              })}
            </CardContent>
          </Card>
        ))
      )}
    </div>
  )
}

// Rejestr zgłoszeń

function ReportsTab({ reports, onEdit }: { reports: Report[]; onEdit: (r: ReportDraft) => void }) {
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {T.reports.intro(AML_COUNTRY.fiu.short, AML_COUNTRY.reportDeadline)}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => onEdit({ status: 'draft', currency: AML_COUNTRY.homeCurrency })}>
          <Plus className="mr-1 h-4 w-4" /> {T.reports.add}
        </Button>
        <Button asChild size="sm" variant="outline">
          <a href={AML_COUNTRY.fiu.url} target="_blank" rel="noreferrer">
            {T.reports.openFiu} <ExternalLink className="ml-1 h-3.5 w-3.5" />
          </a>
        </Button>
      </div>
      {reports.length === 0 ? (
        <p className="text-sm text-muted-foreground">{T.reports.empty}</p>
      ) : (
        <div className="space-y-2">
          {reports.map(r => (
            <button
              key={r.id}
              type="button"
              onClick={() => onEdit(r)}
              className="block w-full rounded-md border p-3 text-left text-sm hover:bg-muted/50"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant="outline"
                  className={r.status === 'draft' ? 'border-red-500/40 text-red-700 dark:text-red-300' : ''}
                >
                  {T.reports.statuses[r.status]}
                </Badge>
                <b>{r.company_name ?? T.reports.noClient}</b>
                {r.amount !== null && <span>{money(Number(r.amount), r.currency || AML_COUNTRY.homeCurrency)}</span>}
                <span className="text-muted-foreground">
                  {fmtDay(r.tx_date ?? r.created_at)}
                  {r.reference_no ? ` · ${r.reference_no}` : ''}
                </span>
              </div>
              <p className="mt-1 line-clamp-2 text-muted-foreground">{r.description}</p>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function ReportDialog({
  office,
  draft,
  clients,
  onClose,
}: {
  office: string | null
  draft: ReportDraft | null
  clients: ClientRow[]
  onClose: (changed: boolean) => void
}) {
  const [f, setF] = useState<ReportDraft>({})
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (draft) setF(draft)
  }, [draft])
  const set = (k: keyof Report, v: unknown) => setF(p => ({ ...p, [k]: v }))
  const save = async () => {
    setSaving(true)
    try {
      await amlApi('/api/office/aml', { method: 'POST', body: JSON.stringify({ ...f, office, action: 'save_report' }) })
      toast.success(T.reports.saved)
      onClose(true)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <Dialog open={!!draft} onOpenChange={o => !o && onClose(false)}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{T.tabs.reports}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="space-y-1">
            <Label className="text-xs">{T.reports.client}</Label>
            <select
              aria-label={T.reports.client}
              className="h-9 w-full rounded-md border bg-background px-2"
              value={f.company_id ?? ''}
              onChange={e => set('company_id', e.target.value || null)}
            >
              <option value="">{T.reports.noClient}</option>
              {clients.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs">{T.reports.txDate}</Label>
              <Input
                aria-label={T.reports.txDate}
                type="date"
                value={f.tx_date ?? ''}
                onChange={e => set('tx_date', e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">
                {T.reports.amount} ({f.currency ?? AML_COUNTRY.homeCurrency})
              </Label>
              <Input
                aria-label={`${T.reports.amount} (${f.currency ?? AML_COUNTRY.homeCurrency})`}
                type="number"
                value={f.amount ?? ''}
                onChange={e => set('amount', e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{T.reports.description}</Label>
            <Textarea
              aria-label={T.reports.description}
              rows={4}
              value={f.description ?? ''}
              onChange={e => set('description', e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{T.reports.status}</Label>
            <select
              aria-label={T.reports.status}
              className="h-9 w-full rounded-md border bg-background px-2"
              value={f.status ?? 'draft'}
              onChange={e => set('status', e.target.value)}
            >
              {Object.entries(T.reports.statuses).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          {f.status && f.status !== 'draft' && (
            <Textarea
              rows={2}
              placeholder={T.reports.reason}
              value={f.decision_reason ?? ''}
              onChange={e => set('decision_reason', e.target.value)}
            />
          )}
          {f.status === 'sent' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs">{T.reports.sentAt}</Label>
                <Input
                  aria-label={T.reports.sentAt}
                  type="date"
                  value={f.sent_at ?? ''}
                  onChange={e => set('sent_at', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">{T.reports.reference}</Label>
                <Input
                  aria-label={T.reports.reference}
                  value={f.reference_no ?? ''}
                  onChange={e => set('reference_no', e.target.value)}
                />
              </div>
            </div>
          )}
          <div className="flex justify-end">
            <Button onClick={save} disabled={saving || !f.description?.trim()}>
              {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {T.reports.save}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// Procedura i szkolenia

/** Od 2027 biuro musi złożyć wniosek o konto w nowym systemie GIIF; ramka znika po ostatnim terminie. */
function SigiifNotice({ today }: { today: string }) {
  // Wniosek o konto w SIGIIF dotyczy tylko Polski
  const stage = AML_PL_LAW ? sigiifStage(today) : null
  if (!stage) return null
  return (
    <div
      data-testid="sigiif"
      className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm lg:col-span-2 dark:border-amber-800 dark:bg-amber-950/30"
    >
      <p className="font-medium">{T.office.sigiifTitle}</p>
      <p>{T.office.sigiif}</p>
      <p className="font-medium">{T.office.sigiifNow[stage]}</p>
      <p className="text-muted-foreground">{T.office.sigiifNeed}</p>
      <a href="https://eli.gov.pl/eli/DU/2026/1801/ogl" target="_blank" rel="noreferrer" className="text-xs underline">
        {T.office.sigiifLaw} <ExternalLink className="inline h-3 w-3" />
      </a>
    </div>
  )
}

function OfficeTab({
  office,
  officeName,
  settings,
  trainings,
  onChange,
}: {
  office: string | null
  officeName: string
  settings: Settings | null
  trainings: Training[]
  onChange: () => void
}) {
  const [s, setS] = useState<Settings>(
    settings ?? {
      responsible_name: '',
      responsible_role: '',
      procedure_adopted_at: null,
      procedure_reviewed_at: null,
      risk_assessment_at: null,
      whistleblowing: false,
    },
  )
  const [t, setT] = useState({ person_name: '', trained_at: todayInCountry(), topic: '' })
  const today = todayInCountry()
  const post = async (body: Record<string, unknown>, ok?: string) => {
    try {
      await amlApi('/api/office/aml', { method: 'POST', body: JSON.stringify({ office, ...body }) })
      if (ok) toast.success(ok)
      onChange()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const last = trainings[0]?.trained_at ?? null
  const riskOld = !s.risk_assessment_at || addMonths(s.risk_assessment_at, 24) < today
  const field = (k: keyof Settings, label: string, type = 'text') => (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Input
        aria-label={label}
        type={type}
        value={(s[k] as string | null) ?? ''}
        onChange={e => setS(p => ({ ...p, [k]: e.target.value }))}
      />
    </div>
  )
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <SigiifNotice today={today} />
      <Card>
        <CardContent className="space-y-3 p-4 text-sm">
          {field('responsible_name', T.office.responsible)}
          {field('responsible_role', T.office.responsibleRole)}
          <div className="grid gap-3 sm:grid-cols-2">
            {field('procedure_adopted_at', T.office.adopted, 'date')}
            {field('procedure_reviewed_at', T.office.reviewed, 'date')}
          </div>
          {field('risk_assessment_at', T.office.riskAssessment, 'date')}
          {riskOld && <p className="text-xs text-amber-700 dark:text-amber-400">{T.office.riskDue}</p>}
          <label className="flex items-start gap-2">
            <Checkbox
              checked={s.whistleblowing}
              onCheckedChange={v => setS(p => ({ ...p, whistleblowing: v === true }))}
              className="mt-0.5"
            />
            {T.office.whistleblowing}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => post({ action: 'save_settings', ...s }, T.office.saved)}>
              {T.office.save}
            </Button>
          </div>
          {AML_PL_LAW && <ProcedureCard office={office} onChange={onChange} />}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="space-y-3 p-4 text-sm">
          <p className="font-semibold">{T.office.trainings}</p>
          <p className="text-xs text-muted-foreground">{T.office.trainingsHint}</p>
          {trainingDue(last, today) && (
            <p className="text-xs text-amber-700 dark:text-amber-400">{T.office.trainingDue}</p>
          )}
          <div className="grid gap-2 sm:grid-cols-3">
            <Input
              placeholder={T.office.person}
              value={t.person_name}
              onChange={e => setT(p => ({ ...p, person_name: e.target.value }))}
            />
            <Input type="date" value={t.trained_at} onChange={e => setT(p => ({ ...p, trained_at: e.target.value }))} />
            <Input
              placeholder={T.office.topic}
              value={t.topic}
              onChange={e => setT(p => ({ ...p, topic: e.target.value }))}
            />
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={!t.person_name.trim()}
            onClick={async () => {
              await post({ action: 'add_training', ...t })
              setT(p => ({ ...p, person_name: '', topic: '' }))
            }}
          >
            <Plus className="mr-1 h-4 w-4" /> {T.office.addTraining}
          </Button>
          {trainings.length === 0 ? (
            <p className="text-xs text-muted-foreground">{T.office.noTrainings}</p>
          ) : (
            <ul className="divide-y">
              {trainings.map(x => (
                <li key={x.id} className="flex items-center gap-2 py-1.5">
                  <span className="w-24 shrink-0">{fmtDay(x.trained_at)}</span>
                  <span className="flex-1">
                    <b>{x.person_name}</b>
                    {x.topic ? ` · ${x.topic}` : ''}
                  </span>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    aria-label="×"
                    onClick={() => post({ action: 'delete_training', id: x.id })}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
