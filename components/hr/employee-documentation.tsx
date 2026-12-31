'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Check, Eye, Loader2, Plus, ShieldAlert, Trash2, Truck, Upload, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { RecordLoading } from '@/components/ui/record-loading'
import { api } from '@/lib/http/client'
import { useApp } from '@/lib/context'
import { DRIVER_KINDS } from '@/lib/hr/documents/kinds'
import { DT } from '@/lib/hr/documents/docs-texts'
import {
  ALL_POSITIONS,
  FILTERS,
  matchesFilter,
  type ComplianceFilter,
  type ComplianceItem,
  type Counts,
  type RequirementRow,
} from '@/lib/hr/documents/compliance'
import { openWorkerFile } from '@/components/hr/worker-documents'
import { DocumentsBulkUpload } from '@/components/hr/documents-bulk-upload'
import type { Worker } from '@/lib/hr/attendance/types'

interface WorkerRow {
  id: string
  name: string
  position: string | null
  contract_type: string | null
  items: ComplianceItem[]
  counts: Counts
}
interface PendingDoc {
  id: string
  worker_id: string
  worker_name: string
  kind: string
  title: string | null
  doc_number: string | null
  issued_on: string | null
  valid_until: string | null
  notes: string | null
  source: string | null
  ai_proposal: {
    kind?: string
    title?: string | null
    doc_number?: string | null
    issued_on?: string | null
    valid_until?: string | null
  } | null
  created_at: string
}
interface Data {
  workers: WorkerRow[]
  pending: PendingDoc[]
  requirements: RequirementRow[]
  positions: string[]
  ready: boolean
}

const TONE: Record<string, string> = {
  missing: 'border-red-400 text-red-700 dark:text-red-400',
  expired: 'border-red-400 text-red-700 dark:text-red-400',
  expiring: 'border-amber-400 text-amber-700 dark:text-amber-400',
  pending: 'border-sky-400 text-sky-700 dark:text-sky-400',
  ok: 'border-emerald-400 text-emerald-700 dark:text-emerald-400',
}

function KindSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {DT.groups.map(g => (
          <SelectGroup key={g.label}>
            <SelectLabel>{g.label}</SelectLabel>
            {g.kinds.map(k => (
              <SelectItem key={k} value={k}>
                {DT.kind(k)}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  )
}

/**
 * Kadry → „Dokumentacja BHP i badania”: zbiorczy widok dokumentów wszystkich pracowników firmy
 * (filtry: brakujące, wygasające, przeterminowane, do zatwierdzenia), zatwierdzanie danych odczytanych przez AI
 * i lista dokumentów wymaganych na stanowiskach.
 */
export function EmployeeDocumentation() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const router = useRouter()
  const sp = useSearchParams()
  const [data, setData] = useState<Data | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [tab, setTab] = useState(sp.get('tab') ?? 'people')
  const [filter, setFilter] = useState<ComplianceFilter>(
    (FILTERS as string[]).includes(sp.get('filter') ?? '') ? (sp.get('filter') as ComplianceFilter) : 'problems',
  )
  const [q, setQ] = useState('')
  const [bulk, setBulk] = useState(false)
  const [workers, setWorkers] = useState<Worker[]>([])

  const load = useCallback(() => {
    if (!companyId) return
    api<Data>(`/api/hr/documentation?companyId=${companyId}`)
      .then(setData)
      .catch(e => {
        setLoadError((e as Error).message)
        toast.error((e as Error).message)
      })
  }, [companyId])
  useEffect(load, [load])

  const setUrl = (k: string, v: string) => {
    const p = new URLSearchParams(sp.toString())
    p.set(k, v)
    router.replace(`?${p.toString()}`, { scroll: false })
  }

  const openBulk = async () => {
    if (!companyId) return
    if (!workers.length) {
      const r = await api<{ workers: Worker[] }>(`/api/hr/attendance/workers?companyId=${companyId}`).catch(e => {
        toast.error((e as Error).message)
        return null
      })
      if (!r) return
      setWorkers(r.workers)
    }
    setBulk(true)
  }

  const totals = useMemo(() => {
    const t: Record<string, number> = { all: 0, problems: 0, missing: 0, expiring: 0, expired: 0, pending: 0 }
    for (const w of data?.workers ?? []) for (const f of FILTERS) if (matchesFilter(w.counts, f)) t[f]++
    return t
  }, [data])

  const rows = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase()
    return (data?.workers ?? [])
      .filter(w => matchesFilter(w.counts, filter))
      .filter(
        w =>
          !needle ||
          w.name.toLocaleLowerCase().includes(needle) ||
          (w.position ?? '').toLocaleLowerCase().includes(needle),
      )
  }, [data, filter, q])

  if (!companyId) return <p className="p-6 text-sm text-muted-foreground">{DT.page.chooseCompany}</p>

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{DT.page.title}</h1>
          <p className="text-sm text-muted-foreground">{DT.page.desc}</p>
        </div>
        <Button onClick={openBulk}>
          <Upload className="mr-1 h-4 w-4" /> {DT.page.addDocs}
        </Button>
      </div>
      <p className="flex items-start gap-2 rounded-md border border-sky-200 bg-sky-50 p-2 text-xs text-sky-900 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-200">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" /> {DT.page.privacy}
      </p>

      <Tabs
        value={tab}
        onValueChange={v => {
          setTab(v)
          setUrl('tab', v)
        }}
      >
        <TabsList>
          <TabsTrigger value="people">{DT.page.tabPeople}</TabsTrigger>
          <TabsTrigger value="review">
            {DT.page.tabReview}
            {data?.pending.length ? (
              <Badge variant="secondary" className="ml-1">
                {data.pending.length}
              </Badge>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="required">{DT.page.tabRequired}</TabsTrigger>
        </TabsList>

        <TabsContent value="people" className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {FILTERS.map(f => (
              <Button
                key={f}
                size="sm"
                variant={filter === f ? 'default' : 'outline'}
                onClick={() => {
                  setFilter(f)
                  setUrl('filter', f)
                }}
              >
                {DT.filters[f]} ({totals[f] ?? 0})
              </Button>
            ))}
            <Input className="h-9 w-64" placeholder={DT.page.search} value={q} onChange={e => setQ(e.target.value)} />
          </div>
          <p className="text-xs text-muted-foreground">{DT.page.reminders}</p>
          {!data ? (
            <RecordLoading error={loadError} />
          ) : !rows.length ? (
            <p className="text-sm text-muted-foreground">{DT.page.empty}</p>
          ) : (
            <div className="divide-y rounded-md border">
              {rows.map(w => (
                <div key={w.id} className="flex flex-wrap items-start justify-between gap-2 p-3">
                  <div className="min-w-48">
                    <div className="font-medium">{w.name}</div>
                    <div className="text-xs text-muted-foreground">{w.position || DT.page.noPosition}</div>
                  </div>
                  <div className="flex flex-1 flex-wrap gap-1">
                    {!w.items.length ? (
                      <span className="text-xs text-muted-foreground">{DT.page.nothingRequired}</span>
                    ) : (
                      w.items.map(i => (
                        <Badge
                          key={`${i.kind}-${i.doc_id ?? 'x'}`}
                          variant="outline"
                          className={`${TONE[i.status]} ${i.doc_id ? 'cursor-pointer' : ''}`}
                          title={DT.status[i.status]}
                          onClick={() =>
                            i.doc_id && openWorkerFile(i.doc_id).catch(e => toast.error((e as Error).message))
                          }
                        >
                          {i.title || DT.kind(i.kind)}: {DT.itemText(i)}
                        </Badge>
                      ))
                    )}
                    {w.items.length > 0 && w.items.every(i => i.status === 'ok') && (
                      <Badge variant="outline" className={TONE.ok}>
                        {DT.page.allOk}
                      </Badge>
                    )}
                  </div>
                  <Button size="sm" variant="ghost" asChild>
                    <Link href={`/hr/attendance?tab=workers&edit=${w.id}`}>{DT.page.open}</Link>
                  </Button>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="review" className="space-y-3">
          <p className="text-sm text-muted-foreground">{DT.review.intro}</p>
          {!data ? (
            <RecordLoading error={loadError} />
          ) : !data.pending.length ? (
            <p className="text-sm text-muted-foreground">{DT.review.empty}</p>
          ) : (
            data.pending.map(d => <ReviewCard key={d.id} doc={d} onDone={load} />)
          )}
        </TabsContent>

        <TabsContent value="required" className="space-y-3">
          {data && <Requirements companyId={companyId} data={data} onChanged={load} />}
        </TabsContent>
      </Tabs>

      {bulk && (
        <DocumentsBulkUpload
          companyId={companyId}
          workers={workers}
          onClose={() => setBulk(false)}
          onSaved={() => load()}
        />
      )}
    </div>
  )
}

function ReviewCard({ doc, onDone }: { doc: PendingDoc; onDone: () => void }) {
  const [f, setF] = useState({
    kind: doc.kind,
    title: doc.title ?? '',
    doc_number: doc.doc_number ?? '',
    issued_on: doc.issued_on ?? '',
    valid_until: doc.valid_until ?? '',
    notes: doc.notes ?? '',
  })
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f, v: string) => setF(x => ({ ...x, [k]: v }))
  const send = async (review: 'approve' | 'reject') => {
    if (review === 'approve' && f.valid_until && f.issued_on && f.valid_until < f.issued_on)
      return toast.error(`${DT.form.validUntil} < ${DT.form.issued}`)
    setBusy(true)
    try {
      await api('/api/hr/attendance/documents', {
        method: 'PATCH',
        body: JSON.stringify(
          review === 'approve'
            ? {
                id: doc.id,
                review,
                kind: f.kind,
                title: f.title || null,
                doc_number: f.doc_number || null,
                issued_on: f.issued_on || null,
                valid_until: f.valid_until || null,
                notes: f.notes || null,
              }
            : { id: doc.id, review },
        ),
      })
      toast.success(review === 'approve' ? DT.review.approved : DT.review.rejected)
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const p = doc.ai_proposal
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">
          {doc.worker_name} · {DT.kind(doc.kind)}
        </CardTitle>
        <CardDescription>
          {[DT.review.source[doc.source ?? ''] ?? null, DT.date(doc.created_at.slice(0, 10))]
            .filter(Boolean)
            .join(' · ')}
          {p && (
            <span className="block">
              {DT.review.proposed}:{' '}
              {[
                p.kind && DT.kind(p.kind),
                p.title,
                p.doc_number,
                p.issued_on && DT.date(p.issued_on),
                p.valid_until && `→ ${DT.date(p.valid_until)}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <Label>{DT.form.kind}</Label>
            <KindSelect value={f.kind} onChange={v => set('kind', v)} />
          </div>
          <div className="space-y-1">
            <Label>{DT.form.title}</Label>
            <Input
              aria-label={DT.form.title}
              value={f.title}
              maxLength={160}
              onChange={e => set('title', e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label>{DT.form.number}</Label>
            <Input
              aria-label={DT.form.number}
              value={f.doc_number}
              maxLength={80}
              onChange={e => set('doc_number', e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label>{DT.form.issued}</Label>
            <Input
              aria-label={DT.form.issued}
              type="date"
              value={f.issued_on}
              onChange={e => set('issued_on', e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label>{DT.form.validUntil}</Label>
            <Input
              aria-label={DT.form.validUntil}
              type="date"
              value={f.valid_until}
              onChange={e => set('valid_until', e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label>{DT.form.notes}</Label>
            <Input
              aria-label={DT.form.notes}
              value={f.notes}
              maxLength={500}
              placeholder={DT.form.notesPlaceholder}
              onChange={e => set('notes', e.target.value)}
            />
          </div>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => openWorkerFile(doc.id).catch(e => toast.error((e as Error).message))}
          >
            <Eye className="mr-1 h-4 w-4" /> {DT.review.file}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => send('reject')}>
            <X className="mr-1 h-4 w-4" /> {DT.review.reject}
          </Button>
          <Button size="sm" disabled={busy} onClick={() => send('approve')}>
            {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Check className="mr-1 h-4 w-4" />}{' '}
            {DT.review.approve}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function Requirements({ companyId, data, onChanged }: { companyId: string; data: Data; onChanged: () => void }) {
  const [position, setPosition] = useState(ALL_POSITIONS)
  const [custom, setCustom] = useState('')
  const [kind, setKind] = useState('medical')
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)

  if (!data.ready) return <p className="text-sm text-muted-foreground">{DT.page.migrationMissing}</p>

  const add = async () => {
    setBusy(true)
    try {
      await api('/api/hr/documentation', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          position: custom.trim() || position,
          kind,
          title: title || null,
        }),
      })
      toast.success(DT.required.added)
      setTitle('')
      setCustom('')
      onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const addDrivers = async () => {
    setBusy(true)
    const pos = custom.trim() || (position !== ALL_POSITIONS ? position : DT.drivers.position)
    try {
      for (const k of DRIVER_KINDS)
        await api('/api/hr/documentation', {
          method: 'POST',
          body: JSON.stringify({ company_id: companyId, position: pos, kind: k, title: null }),
        })
      toast.success(DT.drivers.done)
      setCustom('')
      onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const remove = async (id: string) => {
    await api(`/api/hr/documentation?companyId=${companyId}&id=${id}`, { method: 'DELETE' })
      .then(() => toast.success(DT.required.removed))
      .catch(e => toast.error((e as Error).message))
    onChanged()
  }
  const byPosition = new Map<string, RequirementRow[]>()
  for (const r of data.requirements) byPosition.set(r.position, [...(byPosition.get(r.position) ?? []), r])

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{DT.required.intro}</p>
      <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-4">
        <div className="space-y-1">
          <Label>{DT.required.position}</Label>
          <Select value={position} onValueChange={setPosition}>
            <SelectTrigger aria-label={DT.required.position}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_POSITIONS}>{DT.required.allPositions}</SelectItem>
              {data.positions.map(p => (
                <SelectItem key={p} value={p}>
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            className="mt-1"
            placeholder={DT.required.newPosition}
            value={custom}
            maxLength={120}
            onChange={e => setCustom(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label>{DT.form.kind}</Label>
          <KindSelect value={kind} onChange={setKind} />
        </div>
        <div className="space-y-1">
          <Label>{DT.form.title}</Label>
          <Input aria-label={DT.form.title} value={title} maxLength={160} onChange={e => setTitle(e.target.value)} />
        </div>
        <div className="flex items-end">
          <Button onClick={add} disabled={busy}>
            {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Plus className="mr-1 h-4 w-4" />}{' '}
            {DT.required.add}
          </Button>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{DT.required.implicit}</p>
      <div className="space-y-2 rounded-md border p-3">
        <div className="flex items-center gap-2 font-medium">
          <Truck className="h-4 w-4" /> {DT.drivers.title}
        </div>
        <p className="text-sm text-muted-foreground">{DT.drivers.text}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={addDrivers} disabled={busy}>
            {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Truck className="mr-1 h-4 w-4" />}{' '}
            {DT.drivers.button}
          </Button>
          <span className="text-xs text-muted-foreground">{DT.drivers.hint}</span>
        </div>
      </div>
      {!data.requirements.length ? (
        <p className="text-sm text-muted-foreground">{DT.required.empty}</p>
      ) : (
        [...byPosition].map(([pos, list]) => (
          <div key={pos} className="rounded-md border p-3">
            <div className="mb-1 font-medium">{pos === ALL_POSITIONS ? DT.required.allPositions : pos}</div>
            <div className="divide-y text-sm">
              {list.map(r => (
                <div key={r.id} className="flex items-center justify-between py-1.5">
                  <span>
                    {DT.kind(r.kind)}
                    {r.title ? ` – ${r.title}` : ''}
                  </span>
                  <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="✕" onClick={() => remove(r.id)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  )
}
