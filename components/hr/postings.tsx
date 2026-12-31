'use client'

/**
 * Kadry → Delegowanie za granicę (A1): rejestr wyjazdów do pracy w innym kraju, status A1 i zgłoszenia
 * w kraju docelowym, ostrzeżenia i „Pakiet dokumentów” (dane do wniosku o A1 i do zgłoszenia + instrukcja).
 * Teksty i zasady kraju wersji: lib/hr/posting/posting-texts.ts.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { scrollPageToTop } from '@/lib/page-scroll'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { AlertTriangle, Copy, ExternalLink, FileText, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { InfoTip } from '@/components/personal/info-tip'
import { PrintPdfButtons } from '@/components/invoicing/print-pdf-buttons'
import { api } from '@/lib/http/client'
import { useApp } from '@/lib/context'
import { countryByCode } from '@/lib/hr/legalization/data'
import { contractLabel } from '@/lib/hr/contract-types'
import {
  A1_STATUSES,
  DECLARATION_STATUSES,
  POSTING_KINDS,
  POSTING_SECTORS,
  isA1Country,
  postingAlerts,
  postingPhase,
  type A1Status,
  type DeclarationStatus,
  type PostingAlert,
  type PostingKind,
  type PostingRow,
} from '@/lib/hr/posting/core'
import { todayInPoland } from '@/lib/hr/posting/today'
import type { PostingProposal } from '@/lib/hr/posting/self-core'
import { PostingFiles } from '@/components/hr/posting-files'
import {
  A1_APPLIES,
  A1_LABELS,
  ALERT_TEXT,
  CITIZENSHIP_NAMES,
  COUNTRY_NAMES,
  COUNTRY_OPTIONS,
  DECL_LABELS,
  FIELD_LABELS,
  FILES,
  HOME,
  KIND_LABELS,
  SECTOR_LABELS,
  UI,
  declarationRequired,
  hostRule,
  type FieldKey,
} from '@/lib/hr/posting/posting-texts'

interface Worker {
  id: string
  first_name: string
  last_name: string
  pesel: string | null
  birth_date: string | null
  birth_place: string | null
  address: string | null
  phone: string | null
  position: string | null
  contract_type: string | null
  contract_start: string | null
  contract_end: string | null
  citizenship: string | null
  id_doc_type: string | null
  id_doc_number: string | null
  active: boolean
}
interface Employer {
  name: string
  nip: string
  address: string
  postal_code: string
  city: string
  email: string | null
  phone: string | null
  regon: string | null
}
type Posting = PostingRow & {
  worker_id: string | null
  person_name: string
  sector: string | null
  job_title: string | null
  work_description: string | null
  client_name: string | null
  client_address: string | null
  client_tax_id: string | null
  work_address: string | null
  contact_name: string | null
  contact_address: string | null
  contact_phone: string | null
  docs_place: string | null
  a1_applied_at: string | null
  a1_number: string | null
  declaration_ref: string | null
  declaration_submitted_at: string | null
  notes: string | null
  files?: unknown
  ai_proposal?: PostingProposal | null
}

const emptyForm = () => ({
  id: '',
  worker_id: '',
  person_name: '',
  host_country: 'DE',
  kind: 'posting' as PostingKind,
  sector: 'construction',
  start_date: '',
  end_date: '',
  job_title: '',
  work_description: '',
  client_name: '',
  client_address: '',
  client_tax_id: '',
  work_address: '',
  contact_name: '',
  contact_address: '',
  contact_phone: '',
  docs_place: '',
  a1_status: 'todo' as A1Status,
  a1_applied_at: '',
  a1_number: '',
  a1_valid_from: '',
  a1_valid_until: '',
  declaration_status: 'todo' as DeclarationStatus,
  declaration_ref: '',
  declaration_submitted_at: '',
  notes: '',
})
type Form = ReturnType<typeof emptyForm>

const d = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '')
const countryName = (code: string) => COUNTRY_NAMES[code] ?? code
const citizenshipName = (code: string | null) =>
  code ? (COUNTRY_NAMES[code] ?? CITIZENSHIP_NAMES[code] ?? countryByCode(code)?.name ?? code) : ''

function alertsOf(p: Posting, today: string, w: Worker | undefined): PostingAlert[] {
  const rule = hostRule(p.host_country)
  return postingAlerts(p, today, {
    declarationRequired: declarationRequired(rule, p.sector),
    workerCitizenship: w?.citizenship,
    a1Applies: A1_APPLIES && isA1Country(p.host_country),
  })
}

export function Postings() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const params = useSearchParams()
  const docRef = useRef<HTMLDivElement>(null)
  const [postings, setPostings] = useState<Posting[] | null>(null)
  const [workers, setWorkers] = useState<Worker[]>([])
  const [employer, setEmployer] = useState<Employer | null>(null)
  const [missing, setMissing] = useState('')
  const [f, setF] = useState<Form | null>(null)
  const [busy, setBusy] = useState(false)
  const [packId, setPackId] = useState<string | null>(params?.get('open') ?? null)
  const [filter, setFilter] = useState<'open' | 'problems' | 'all'>('open')
  const today = todayInPoland()

  const load = useCallback(() => {
    if (!companyId) return
    api<{ postings: Posting[]; workers: Worker[]; employer: Employer }>(`/api/hr/postings?companyId=${companyId}`)
      .then(r => {
        setPostings(r.postings)
        setWorkers(r.workers)
        setEmployer(r.employer)
      })
      .catch(e => {
        setPostings([])
        if ((e as Error & { data?: { missing?: boolean } }).data?.missing) setMissing((e as Error).message)
        else toast.error((e as Error).message)
      })
  }, [companyId])
  useEffect(load, [load])

  const workerOf = useCallback((id: string | null) => workers.find(w => w.id === id), [workers])
  const rows = useMemo(() => {
    const list = (postings ?? []).map(p => ({ p, alerts: alertsOf(p, today, workerOf(p.worker_id)) }))
    if (filter === 'all') return list
    if (filter === 'problems') return list.filter(r => r.alerts.length)
    return list.filter(r => postingPhase(r.p, today) !== 'ended')
  }, [postings, filter, today, workerOf])

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF(p => (p ? { ...p, [k]: v } : p))

  const edit = (p: Posting) => {
    const base = emptyForm()
    const next = { ...base } as Record<string, string>
    for (const k of Object.keys(base)) {
      const v = (p as unknown as Record<string, unknown>)[k]
      next[k] = v == null ? '' : String(v)
    }
    setF(next as unknown as Form)
    setPackId(null)
    scrollPageToTop()
  }

  const save = async () => {
    if (!f || !companyId) return
    setBusy(true)
    try {
      const r = await api<{ id: string }>('/api/hr/postings', {
        method: 'POST',
        body: JSON.stringify({ ...f, id: f.id || undefined, company_id: companyId, worker_id: f.worker_id || null }),
      })
      toast.success(UI.saved)
      setF(null)
      setPackId(r.id)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async (p: Posting) => {
    if (!window.confirm(UI.confirmDelete)) return
    try {
      await api(`/api/hr/postings/${p.id}`, { method: 'DELETE' })
      toast.success(UI.deleted)
      if (packId === p.id) setPackId(null)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (!companyId) return null
  const packed = postings?.find(p => p.id === packId) ?? null
  const rule = f ? hostRule(f.host_country) : null

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 pt-2 pb-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          {UI.title}
          <InfoTip icon="help" label={UI.title}>
            {UI.help}
          </InfoTip>
        </h1>
        <Button
          onClick={() => {
            setF(emptyForm())
            setPackId(null)
          }}
          disabled={!!missing}
        >
          <Plus className="mr-1.5 h-4 w-4" /> {UI.add}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground print:hidden">
        {UI.limosaNote}{' '}
        {UI.tripsLink && (
          <Link href="/hr/delegacje" className="underline underline-offset-2">
            {UI.tripsLink}
          </Link>
        )}
      </p>

      {missing && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {missing}
        </div>
      )}

      {f && rule && (
        <Card className="print:hidden">
          <CardHeader>
            <CardTitle className="text-base">{f.id ? UI.edit : UI.add}</CardTitle>
            <CardDescription>{UI.fromHr}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1">
                <Label>{UI.worker}</Label>
                <Select
                  value={f.worker_id || 'none'}
                  onValueChange={v => {
                    const w = workers.find(x => x.id === v)
                    setF(p =>
                      p
                        ? {
                            ...p,
                            worker_id: v === 'none' ? '' : v,
                            person_name: w ? `${w.first_name} ${w.last_name}` : p.person_name,
                            job_title: p.job_title || w?.position || '',
                          }
                        : p,
                    )
                  }}
                >
                  <SelectTrigger aria-label={UI.worker}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{UI.otherPerson}</SelectItem>
                    {workers.map(w => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.last_name} {w.first_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{UI.personName}</Label>
                <Input
                  aria-label={UI.personName}
                  value={f.person_name}
                  onChange={e => set('person_name', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>{UI.country}</Label>
                <Select value={f.host_country} onValueChange={v => set('host_country', v)}>
                  <SelectTrigger aria-label={UI.country}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {COUNTRY_OPTIONS.map(c => (
                      <SelectItem key={c} value={c}>
                        {countryName(c)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{UI.kind}</Label>
                <Select value={f.kind} onValueChange={v => set('kind', v as PostingKind)}>
                  <SelectTrigger aria-label={UI.kind}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {POSTING_KINDS.map(k => (
                      <SelectItem key={k} value={k}>
                        {KIND_LABELS[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{UI.sector}</Label>
                <Select value={f.sector || 'other'} onValueChange={v => set('sector', v)}>
                  <SelectTrigger aria-label={UI.sector}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {POSTING_SECTORS.map(s => (
                      <SelectItem key={s} value={s}>
                        {SECTOR_LABELS[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label>{UI.start}</Label>
                  <Input
                    aria-label={UI.start}
                    type="date"
                    value={f.start_date}
                    onChange={e => set('start_date', e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>{UI.end}</Label>
                  <Input
                    aria-label={UI.end}
                    type="date"
                    value={f.end_date}
                    onChange={e => set('end_date', e.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label>{UI.jobTitle}</Label>
                <Input aria-label={UI.jobTitle} value={f.job_title} onChange={e => set('job_title', e.target.value)} />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>{UI.workDescription}</Label>
                <Input
                  aria-label={UI.workDescription}
                  value={f.work_description}
                  onChange={e => set('work_description', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>{UI.clientName}</Label>
                <Input
                  aria-label={UI.clientName}
                  value={f.client_name}
                  onChange={e => set('client_name', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>{UI.clientAddress}</Label>
                <Input
                  aria-label={UI.clientAddress}
                  value={f.client_address}
                  onChange={e => set('client_address', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>{UI.clientTaxId}</Label>
                <Input
                  aria-label={UI.clientTaxId}
                  value={f.client_tax_id}
                  onChange={e => set('client_tax_id', e.target.value)}
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>{UI.workAddress}</Label>
                <Input
                  aria-label={UI.workAddress}
                  value={f.work_address}
                  onChange={e => set('work_address', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>{UI.contactName}</Label>
                <Input
                  aria-label={UI.contactName}
                  value={f.contact_name}
                  onChange={e => set('contact_name', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>{UI.contactAddress}</Label>
                <Input
                  aria-label={UI.contactAddress}
                  value={f.contact_address}
                  onChange={e => set('contact_address', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>{UI.contactPhone}</Label>
                <Input
                  aria-label={UI.contactPhone}
                  value={f.contact_phone}
                  onChange={e => set('contact_phone', e.target.value)}
                />
              </div>
              <div className="space-y-1 sm:col-span-2 lg:col-span-3">
                <Label>{UI.docsPlace}</Label>
                <Input
                  aria-label={UI.docsPlace}
                  value={f.docs_place}
                  onChange={e => set('docs_place', e.target.value)}
                />
              </div>
            </div>

            {A1_APPLIES && isA1Country(f.host_country) && (
              <div className="space-y-2 rounded-lg border p-3">
                <div className="text-sm font-semibold">{UI.a1Section}</div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <div className="space-y-1">
                    <Label>{UI.a1Status}</Label>
                    <Select value={f.a1_status} onValueChange={v => set('a1_status', v as A1Status)}>
                      <SelectTrigger aria-label={UI.a1Status}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {A1_STATUSES.map(s => (
                          <SelectItem key={s} value={s}>
                            {A1_LABELS[s]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label>{UI.a1AppliedAt}</Label>
                    <Input
                      aria-label={UI.a1AppliedAt}
                      type="date"
                      value={f.a1_applied_at}
                      onChange={e => set('a1_applied_at', e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{UI.a1Number}</Label>
                    <Input
                      aria-label={UI.a1Number}
                      value={f.a1_number}
                      onChange={e => set('a1_number', e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{UI.a1From}</Label>
                    <Input
                      aria-label={UI.a1From}
                      type="date"
                      value={f.a1_valid_from}
                      onChange={e => set('a1_valid_from', e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{UI.a1Until}</Label>
                    <Input
                      aria-label={UI.a1Until}
                      type="date"
                      value={f.a1_valid_until}
                      onChange={e => set('a1_valid_until', e.target.value)}
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-2 rounded-lg border p-3">
              <div className="text-sm font-semibold">
                {UI.declSection}: {rule.declaration}
              </div>
              {!declarationRequired(rule, f.sector) && (
                <p className="text-xs text-muted-foreground">{UI.declOptional}</p>
              )}
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label>{UI.declStatus}</Label>
                  <Select
                    value={f.declaration_status}
                    onValueChange={v => set('declaration_status', v as DeclarationStatus)}
                  >
                    <SelectTrigger aria-label={UI.declStatus}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DECLARATION_STATUSES.map(s => (
                        <SelectItem key={s} value={s}>
                          {DECL_LABELS[s]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>{UI.declRef}</Label>
                  <Input
                    aria-label={UI.declRef}
                    value={f.declaration_ref}
                    onChange={e => set('declaration_ref', e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>{UI.declAt}</Label>
                  <Input
                    aria-label={UI.declAt}
                    type="date"
                    value={f.declaration_submitted_at}
                    onChange={e => set('declaration_submitted_at', e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <Label>{UI.notes}</Label>
              <Textarea aria-label={UI.notes} rows={2} value={f.notes} onChange={e => set('notes', e.target.value)} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={save} disabled={busy}>
                {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} {UI.save}
              </Button>
              <Button variant="outline" onClick={() => setF(null)}>
                {UI.cancel}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {packed && employer && (
        <PostingPackage
          posting={packed}
          worker={workerOf(packed.worker_id)}
          employer={employer}
          docRef={docRef}
          onClose={() => setPackId(null)}
          companyId={companyId}
          onChanged={load}
        />
      )}

      <Card className="print:hidden">
        <CardContent className="space-y-3 pt-6">
          <div className="flex flex-wrap gap-2">
            {(['open', 'problems', 'all'] as const).map(k => (
              <Button key={k} size="sm" variant={filter === k ? 'default' : 'outline'} onClick={() => setFilter(k)}>
                {k === 'open' ? UI.filterOpen : k === 'problems' ? UI.filterProblems : UI.filterAll}
              </Button>
            ))}
          </div>
          {postings === null ? (
            <div className="flex justify-center p-6">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : !rows.length ? (
            <p className="p-4 text-center text-sm text-muted-foreground">{UI.empty}</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{UI.colPerson}</TableHead>
                    <TableHead>{UI.colCountry}</TableHead>
                    <TableHead>{UI.colDates}</TableHead>
                    <TableHead>{UI.colA1}</TableHead>
                    <TableHead>{UI.colDecl}</TableHead>
                    <TableHead>{UI.colAlerts}</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map(({ p, alerts }) => (
                    <TableRow key={p.id} className={packId === p.id ? 'bg-muted/50' : undefined}>
                      <TableCell className="font-medium">{p.person_name}</TableCell>
                      <TableCell>{countryName(p.host_country)}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        {d(p.start_date)} – {d(p.end_date)}
                        <div className="text-xs text-muted-foreground">{UI.phase[postingPhase(p, today)]}</div>
                      </TableCell>
                      <TableCell>
                        {A1_APPLIES && isA1Country(p.host_country) ? (
                          <>
                            <Badge variant={p.a1_status === 'issued' ? 'secondary' : 'outline'}>
                              {A1_LABELS[p.a1_status]}
                            </Badge>
                            {p.a1_valid_until && (
                              <div className="text-xs text-muted-foreground">→ {d(p.a1_valid_until)}</div>
                            )}
                          </>
                        ) : (
                          <span className="text-xs text-muted-foreground">{A1_LABELS.not_needed}</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={p.declaration_status === 'submitted' ? 'secondary' : 'outline'}>
                          {DECL_LABELS[p.declaration_status]}
                        </Badge>
                      </TableCell>
                      <TableCell className="max-w-[260px]">
                        {alerts.map(a => (
                          <div key={a} className="flex items-start gap-1 text-xs text-amber-700 dark:text-amber-400">
                            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {ALERT_TEXT[a]}
                          </div>
                        ))}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setPackId(p.id)
                            setF(null)
                          }}
                        >
                          <FileText className="mr-1 h-4 w-4" /> {UI.package}
                        </Button>
                        <Button size="icon" variant="ghost" onClick={() => edit(p)} aria-label={UI.edit}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button size="icon" variant="ghost" onClick={() => remove(p)} aria-label={UI.confirmDelete}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

/** Wiersz tabeli w pakiecie: pusta wartość = „uzupełnij”; kliknięcie wartości kopiuje ją (do wklejenia na portalu). */
function Row({ label, value }: { label: string; value: string | null | undefined }) {
  const v = value?.trim()
  const copy = () => {
    if (!v) return
    navigator.clipboard
      .writeText(v)
      .then(() => toast.success(`${FILES.copied}: ${label}`))
      .catch(() => null)
  }
  return (
    <tr className="group border-b last:border-0">
      <td className="w-[38%] py-1 pr-3 align-top text-gray-600">{label}</td>
      <td className="py-1 align-top font-medium">
        {v ? (
          <button
            type="button"
            onClick={copy}
            title={FILES.copy}
            className="inline-flex items-start gap-1 text-left hover:text-blue-700 print:pointer-events-none"
          >
            <span>{v}</span>
            <Copy className="mt-0.5 h-3 w-3 shrink-0 opacity-0 group-hover:opacity-60 print:hidden" />
          </button>
        ) : (
          <span className="text-red-600">{UI.missing}</span>
        )}
      </td>
    </tr>
  )
}

function PostingPackage({
  posting: p,
  worker: w,
  employer: e,
  docRef,
  onClose,
  companyId,
  onChanged,
}: {
  posting: Posting
  worker: Worker | undefined
  employer: Employer
  docRef: React.RefObject<HTMLDivElement | null>
  onClose: () => void
  companyId: string
  onChanged: () => void
}) {
  const rule = hostRule(p.host_country)
  const a1 = A1_APPLIES && isA1Country(p.host_country)
  const form = HOME.form(p.kind)
  const sector = (p.sector ?? 'other') as keyof typeof SECTOR_LABELS
  const extras = (rule.extras ?? []).filter(x => x.sector === p.sector)
  const foreign = !!w?.citizenship && !isA1Country(w.citizenship)
  const employerAddress = [e.address, [e.postal_code, e.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  const period = `${d(p.start_date)} – ${d(p.end_date)}`
  const birth = [d(w?.birth_date), w?.birth_place].filter(Boolean).join(', ')
  const idDoc = w?.id_doc_number ? `${UI.idDocTypes[w.id_doc_type ?? ''] ?? ''} ${w.id_doc_number}`.trim() : ''
  const client = [p.client_name, p.client_address, p.client_tax_id].filter(Boolean).join(', ')
  const contact = [p.contact_name, p.contact_address, p.contact_phone].filter(Boolean).join(', ')
  const a1Text = p.a1_number
    ? `${p.a1_number}${p.a1_valid_from ? `, ${d(p.a1_valid_from)} – ${d(p.a1_valid_until)}` : ''}`
    : A1_LABELS[p.a1_status]

  const declField = (k: FieldKey): [string, string | null | undefined][] => {
    switch (k) {
      case 'employer':
        return [
          [
            FIELD_LABELS.employer,
            [e.name, e.nip && `${UI.employerRows.nip} ${e.nip}`, employerAddress].filter(Boolean).join(', '),
          ],
        ]
      case 'person':
        return [[FIELD_LABELS.person, p.person_name]]
      case 'birth':
        return [[FIELD_LABELS.birth, birth]]
      case 'citizenship':
        return [[FIELD_LABELS.citizenship, citizenshipName(w?.citizenship ?? null)]]
      case 'idDoc':
        return [[FIELD_LABELS.idDoc, idDoc]]
      case 'address':
        return [[FIELD_LABELS.address, w?.address]]
      case 'jobTitle':
        return [[FIELD_LABELS.jobTitle, p.job_title]]
      case 'dates':
        return [[FIELD_LABELS.dates, period]]
      case 'workAddress':
        return [[FIELD_LABELS.workAddress, p.work_address]]
      case 'client':
        return [[FIELD_LABELS.client, client]]
      case 'contact':
        return [[FIELD_LABELS.contact, contact]]
      case 'docsPlace':
        return [[FIELD_LABELS.docsPlace, p.docs_place]]
      case 'sector':
        return [[FIELD_LABELS.sector, SECTOR_LABELS[sector]]]
      case 'a1':
        return [[FIELD_LABELS.a1, a1Text]]
    }
  }

  return (
    <Card>
      <CardHeader className="print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">
            {UI.package}: {p.person_name} → {rule.name}
          </CardTitle>
          <div className="flex flex-wrap gap-2">
            <PrintPdfButtons target={docRef} fileName={`${UI.package} ${p.person_name} ${rule.code}`} size="sm" />
            <Button size="sm" variant="ghost" onClick={onClose}>
              {UI.closePackage}
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <PostingFiles
          postingId={p.id}
          companyId={companyId}
          personName={p.person_name}
          files={p.files}
          proposal={p.ai_proposal ?? null}
          onChanged={onChanged}
        />
        <p className="text-xs text-muted-foreground print:hidden">{FILES.copyHint}</p>
        <div ref={docRef} className="mx-auto max-w-[210mm] space-y-5 bg-white p-6 text-[13px] leading-snug text-black">
          <div>
            <h2 className="text-lg font-bold">{UI.docTitle}</h2>
            <div className="text-sm">{UI.docSubtitle(p.person_name, `${rule.name}, ${period}`)}</div>
            <p className="mt-1 text-xs text-gray-600">{UI.docDisclaimer}</p>
          </div>

          {a1 && p.a1_status !== 'not_needed' && (
            <section className="space-y-2">
              <h3 className="font-semibold">{UI.a1DataTitle(form)}</h3>
              <p className="text-xs text-gray-600">{HOME.formTitle(p.kind)}</p>
              <table className="w-full">
                <tbody>
                  <Row label={`${FIELD_LABELS.employer}: ${UI.employerRows.name}`} value={e.name} />
                  <Row label={UI.employerRows.nip} value={e.nip} />
                  {e.regon !== undefined && <Row label={UI.employerRows.regon} value={e.regon} />}
                  <Row label={UI.employerRows.address} value={employerAddress} />
                  <Row label={UI.employerRows.contact} value={[e.phone, e.email].filter(Boolean).join(', ')} />
                  <Row label={UI.personRows.name} value={p.person_name} />
                  <Row label={UI.personRows.pesel} value={w?.pesel} />
                  <Row label={UI.personRows.birth} value={birth} />
                  <Row label={UI.personRows.citizenship} value={citizenshipName(w?.citizenship ?? null)} />
                  <Row label={UI.personRows.idDoc} value={idDoc} />
                  <Row label={UI.personRows.address} value={w?.address} />
                  <Row
                    label={UI.personRows.contract}
                    value={
                      w
                        ? `${contractLabel(w.contract_type)}${w.contract_start ? `, ${UI.since} ${d(w.contract_start)}` : ''}`
                        : ''
                    }
                  />
                  <Row label={UI.postingRows.country} value={rule.name} />
                  <Row label={UI.postingRows.period} value={period} />
                  <Row label={UI.postingRows.kind} value={KIND_LABELS[p.kind]} />
                  <Row label={UI.postingRows.job} value={p.job_title} />
                  <Row label={UI.postingRows.description} value={p.work_description} />
                  <Row label={UI.postingRows.client} value={client} />
                  <Row label={UI.postingRows.workAddress} value={p.work_address} />
                </tbody>
              </table>
              <h4 className="pt-1 font-semibold">{UI.a1StepsTitle}</h4>
              <ol className="list-decimal space-y-0.5 pl-5">
                {HOME.steps(p.kind).map(s => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
              {p.kind === 'posting' && (
                <>
                  <h4 className="pt-1 font-semibold">{UI.a1ConditionsTitle}</h4>
                  <ul className="list-disc space-y-0.5 pl-5">
                    {HOME.conditions.map(s => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}
          {!a1 && HOME.noA1Note && (
            <section className="rounded border border-amber-400 p-2 text-xs">{HOME.noA1Note}</section>
          )}

          <section className="space-y-2" style={{ breakBefore: 'page' }}>
            <h3 className="font-semibold">{UI.declDataTitle(rule.declaration)}</h3>
            <table className="w-full">
              <tbody>
                <Row label={UI.authority} value={rule.authority} />
                <Row label={UI.portal} value={rule.url} />
                <Row label={UI.deadline} value={rule.when} />
                {rule.fields.flatMap(declField).map(([label, value]) => (
                  <Row key={label} label={label} value={value} />
                ))}
              </tbody>
            </table>
            <h4 className="pt-1 font-semibold">{UI.declStepsTitle}</h4>
            <ol className="list-decimal space-y-0.5 pl-5">
              {rule.steps.map(s => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            <a
              href={rule.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-blue-700 underline print:hidden"
            >
              {UI.openPortal} <ExternalLink className="h-3 w-3" />
            </a>
          </section>

          <section className="space-y-1">
            <h3 className="font-semibold">{UI.onSiteTitle}</h3>
            <ul className="list-disc space-y-0.5 pl-5">
              {rule.onSite.map(s => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </section>

          {!!extras.length && (
            <section className="space-y-1">
              <h3 className="font-semibold">{UI.extrasTitle}</h3>
              <ul className="list-disc space-y-0.5 pl-5">
                {extras.map(x => (
                  <li key={x.text}>{x.text}</li>
                ))}
              </ul>
            </section>
          )}

          {foreign && rule.thirdCountry && (
            <section className="rounded border border-amber-400 p-2">
              <h3 className="font-semibold">{UI.thirdCountryTitle}</h3>
              <p>{rule.thirdCountry}</p>
            </section>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
