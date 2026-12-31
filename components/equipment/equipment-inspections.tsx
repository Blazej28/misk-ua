'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ExternalLink, HardHat, Loader2, Pencil, Plus, Search, ShieldCheck, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { useCompanyAccess } from '@/lib/use-company-access'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { appendUploadFile } from '@/lib/storage/staged-upload'
import {
  DEVICE_CATEGORIES,
  INSPECTION_KINDS,
  daysBetween,
  dmy,
  guessDeviceCategory,
  inspectionStatus,
  isSupervision,
  type DeviceCategory,
  type EquipmentInspection,
  type EquipmentSubject,
  type InspectionKind,
  type InspectionStatus,
  type QualifiedOperator,
  type SubjectKind,
} from '@/lib/equipment/core'
import { EQUIPMENT_COUNTRY, EQUIPMENT_WORDS, ET } from '@/lib/equipment/texts'

type Data = {
  inspections: EquipmentInspection[]
  subjects: EquipmentSubject[]
  operators: Record<string, QualifiedOperator[]>
}
type Subject = { kind: SubjectKind; id: string; name: string }

const STATUS_CLASS: Record<InspectionStatus, string> = {
  valid: 'bg-green-100 text-green-800 dark:bg-green-950/50 dark:text-green-300',
  expiring: 'bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200',
  expired: 'bg-red-100 text-red-800 dark:bg-red-950/50 dark:text-red-300',
  none: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
}
const selectCls =
  'h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus:outline-none focus:ring-1 focus:ring-ring'

const todayIso = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: EQUIPMENT_COUNTRY.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

async function send<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok || j.error) throw new Error(j.error || ET.errSave)
  return j as T
}

function useInspections(companyId: string | null, subject?: Subject | null) {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    if (!companyId) return
    const p = new URLSearchParams({ company_id: companyId })
    if (subject) {
      p.set('subject_kind', subject.kind)
      p.set('subject_id', subject.id)
    }
    try {
      setData(await send<Data>(`/api/badania-sprzetu?${p}`, 'GET'))
      setError(null)
    } catch (e) {
      setError((e as Error).message || ET.errLoad)
    }
  }, [companyId, subject?.kind, subject?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    load()
  }, [load])
  return { data, error, reload: load }
}

function useCanEdit(companyId: string | null) {
  const access = useCompanyAccess(companyId)
  return !!access && !access.preview && (access.isSuperAdmin || access.permissions.includes('fleet'))
}

function StatusLine({ i, today }: { i: EquipmentInspection; today: string }) {
  const st = inspectionStatus(i.dueDate, today)
  const n = i.dueDate ? daysBetween(today, i.dueDate) : null
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <Badge variant="outline" className={`border-0 ${STATUS_CLASS[st]}`}>
        {ET.status[st]}
      </Badge>
      {i.dueDate && <span>{ET.until(dmy(i.dueDate))}</span>}
      {n !== null && <span className="text-muted-foreground">{n < 0 ? ET.overdue(-n) : ET.daysLeft(n)}</span>}
      {i.lastDate && <span className="text-muted-foreground">· {ET.lastOn(dmy(i.lastDate))}</span>}
    </div>
  )
}

function InspectionRow({
  i,
  today,
  operators,
  showSubject,
  canEdit,
  onEdit,
}: {
  i: EquipmentInspection
  today: string
  operators?: QualifiedOperator[]
  showSubject: boolean
  canEdit: boolean
  onEdit: () => void
}) {
  return (
    <div className="space-y-1.5 border-b py-3 last:border-0">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          {showSubject && <div className="truncate font-medium">{i.subjectName}</div>}
          <div className={showSubject ? 'text-sm' : 'font-medium'}>
            {ET.kinds[i.kind]}
            {i.deviceCategory && (
              <span className="text-muted-foreground"> · {ET.deviceCategories[i.deviceCategory]}</span>
            )}
          </div>
          <div className="text-xs text-muted-foreground">
            {[i.registryNumber, i.inspector].filter(Boolean).join(' · ')}
          </div>
        </div>
        <div className="flex shrink-0 gap-1">
          {i.fileUrl && (
            <Button asChild variant="ghost" size="icon" title={ET.openFile}>
              <a href={i.fileUrl} target="_blank" rel="noreferrer">
                <ExternalLink className="h-4 w-4" />
              </a>
            </Button>
          )}
          {canEdit && (
            <Button variant="ghost" size="icon" title={ET.edit} onClick={onEdit}>
              <Pencil className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
      <StatusLine i={i} today={today} />
      {isSupervision(i.kind) && operators && (
        <div className="rounded-md bg-muted/50 p-2 text-xs">
          <div className="mb-1 flex items-center gap-1 font-medium">
            <ShieldCheck className="h-3.5 w-3.5" /> {ET.operators}
          </div>
          {operators.length ? (
            <ul className="space-y-0.5">
              {operators.map(o => (
                <li key={`${o.workerId}:${o.docKind}`}>
                  {o.name}
                  <span className="text-muted-foreground">
                    {o.title ? ` – ${o.title}` : ''}
                    {o.validUntil ? ` (${ET.until(dmy(o.validUntil))})` : ''}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="text-amber-800 dark:text-amber-300">{ET.operatorsNone}</div>
          )}
        </div>
      )}
      {i.notes && <div className="whitespace-pre-line text-xs text-muted-foreground">{i.notes}</div>}
    </div>
  )
}

type Form = {
  subject: string
  subjectName: string
  kind: InspectionKind
  deviceCategory: DeviceCategory | ''
  registryNumber: string
  inspector: string
  lastDate: string
  dueDate: string
  notes: string
}

function InspectionDialog({
  companyId,
  inspection,
  subjects,
  fixedSubject,
  onClose,
  onSaved,
}: {
  companyId: string
  inspection: EquipmentInspection | null
  subjects: EquipmentSubject[]
  fixedSubject?: Subject | null
  onClose: () => void
  onSaved: () => void
}) {
  const initialSubject = inspection
    ? inspection.subjectKind === 'other'
      ? 'other'
      : `${inspection.subjectKind}:${inspection.subjectId}`
    : fixedSubject
      ? `${fixedSubject.kind}:${fixedSubject.id}`
      : ''
  const [form, setForm] = useState<Form>({
    subject: initialSubject,
    subjectName: inspection?.subjectKind === 'other' ? inspection.subjectName : '',
    kind: inspection?.kind ?? 'udt_periodic',
    deviceCategory: inspection?.deviceCategory ?? '',
    registryNumber: inspection?.registryNumber ?? '',
    inspector: inspection?.inspector ?? '',
    lastDate: inspection?.lastDate ?? '',
    dueDate: inspection?.dueDate ?? '',
    notes: inspection?.notes ?? '',
  })
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm(f => ({ ...f, [k]: v }))
  const pickable = useMemo(() => {
    const list = [...subjects]
    if (fixedSubject && !list.some(s => s.kind === fixedSubject.kind && s.id === fixedSubject.id))
      list.unshift(fixedSubject)
    return list
  }, [subjects, fixedSubject])
  const chosen = pickable.find(s => `${s.kind}:${s.id}` === form.subject)
  const subjectLabel = chosen?.name ?? form.subjectName

  // rodzaj urządzenia z nazwy sprzętu (wózek, podest, żuraw…) – podpowiedź przy badaniu UDT
  useEffect(() => {
    if (!isSupervision(form.kind) || form.deviceCategory || !subjectLabel) return
    const g = guessDeviceCategory(subjectLabel, EQUIPMENT_WORDS.categories)
    if (g) set('deviceCategory', g)
  }, [form.kind, subjectLabel]) // eslint-disable-line react-hooks/exhaustive-deps

  const uploadFile = async (f: File): Promise<string> => {
    const fd = new FormData()
    await appendUploadFile(fd, companyId, f)
    fd.append('companyId', companyId)
    fd.append('documentType', 'other')
    fd.append('documentName', `${ET.kinds[form.kind]} – ${subjectLabel}`.slice(0, 200))
    const res = await fetch('/api/documents/upload', { method: 'POST', body: fd })
    const j = await res.json().catch(() => ({}))
    if (!res.ok || !j.success || !j.document?.id) throw new Error(j.error || ET.errSave)
    return String(j.document.id)
  }

  const save = async () => {
    const [kind, id] = form.subject === 'other' || !form.subject ? ['other', null] : form.subject.split(':')
    if (kind === 'other' && !form.subjectName.trim()) return toast.error(ET.errSubject)
    setBusy(true)
    try {
      const documentId = file ? await uploadFile(file) : undefined
      const body = {
        company_id: companyId,
        subject_kind: kind,
        subject_id: id,
        subject_name: kind === 'other' ? form.subjectName : (chosen?.name ?? form.subjectName),
        kind: form.kind,
        device_category: form.deviceCategory || null,
        registry_number: form.registryNumber,
        inspector: form.inspector,
        last_date: form.lastDate,
        due_date: form.dueDate,
        notes: form.notes,
        ...(documentId ? { document_id: documentId } : {}),
      }
      const r = await send<{ reminded: boolean }>(
        '/api/badania-sprzetu',
        inspection ? 'PATCH' : 'POST',
        inspection ? { ...body, id: inspection.id } : body,
      )
      toast.success(r.reminded ? ET.savedReminders : ET.saved)
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!inspection) return
    setBusy(true)
    try {
      await send(`/api/badania-sprzetu?company_id=${encodeURIComponent(companyId)}&id=${inspection.id}`, 'DELETE')
      toast.success(ET.deleted)
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const groups: SubjectKind[] = ['vehicle', 'tool', 'lease']
  return (
    <Dialog open onOpenChange={o => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{inspection ? ET.edit : ET.add}</DialogTitle>
          <DialogDescription>{ET.cardHint}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {!fixedSubject && (
            <div className="space-y-1">
              <Label>{ET.subject}</Label>
              <select
                aria-label={ET.subject}
                className={selectCls}
                value={form.subject}
                onChange={e => set('subject', e.target.value)}
              >
                <option value="">{ET.subjectPick}</option>
                {groups.map(g => {
                  const items = pickable.filter(s => s.kind === g)
                  return items.length ? (
                    <optgroup key={g} label={ET.subjectKinds[g]}>
                      {items.map(s => (
                        <option key={s.id} value={`${s.kind}:${s.id}`}>
                          {s.name}
                        </option>
                      ))}
                    </optgroup>
                  ) : null
                })}
                <option value="other">{ET.subjectOther}</option>
              </select>
            </div>
          )}
          {form.subject === 'other' && (
            <div className="space-y-1">
              <Label>{ET.subjectName}</Label>
              <Input
                aria-label={ET.subjectName}
                value={form.subjectName}
                maxLength={200}
                placeholder={ET.subjectNamePlaceholder}
                onChange={e => set('subjectName', e.target.value)}
              />
            </div>
          )}
          <div className="space-y-1">
            <Label>{ET.kind}</Label>
            <select
              aria-label={ET.kind}
              className={selectCls}
              value={form.kind}
              onChange={e => set('kind', e.target.value as InspectionKind)}
            >
              {INSPECTION_KINDS.map(k => (
                <option key={k} value={k}>
                  {ET.kinds[k]}
                </option>
              ))}
            </select>
          </div>
          {isSupervision(form.kind) && (
            <div className="space-y-1">
              <Label>{ET.deviceCategory}</Label>
              <select
                aria-label={ET.deviceCategory}
                className={selectCls}
                value={form.deviceCategory}
                onChange={e => set('deviceCategory', e.target.value as DeviceCategory | '')}
              >
                <option value="">—</option>
                {DEVICE_CATEGORIES.map(c => (
                  <option key={c} value={c}>
                    {ET.deviceCategories[c]}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{ET.registryNumber}</Label>
              <Input
                aria-label={ET.registryNumber}
                value={form.registryNumber}
                maxLength={60}
                onChange={e => set('registryNumber', e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>{ET.inspector}</Label>
              <Input
                aria-label={ET.inspector}
                value={form.inspector}
                maxLength={200}
                placeholder={ET.inspectorPlaceholder}
                onChange={e => set('inspector', e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>{ET.lastDate}</Label>
              <Input
                aria-label={ET.lastDate}
                type="date"
                value={form.lastDate}
                onChange={e => set('lastDate', e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>{ET.dueDate}</Label>
              <Input
                aria-label={ET.dueDate}
                type="date"
                value={form.dueDate}
                onChange={e => set('dueDate', e.target.value)}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{ET.dueHint}</p>
          <div className="space-y-1">
            <Label>{ET.file}</Label>
            {inspection?.fileUrl && (
              <div className="text-xs">
                {ET.fileCurrent}:{' '}
                <a className="underline" href={inspection.fileUrl} target="_blank" rel="noreferrer">
                  {inspection.fileName || ET.openFile}
                </a>
              </div>
            )}
            <Input type="file" accept="application/pdf,image/*" onChange={e => setFile(e.target.files?.[0] ?? null)} />
            <p className="text-xs text-muted-foreground">{ET.inDocuments}</p>
          </div>
          <div className="space-y-1">
            <Label>{ET.notes}</Label>
            <Textarea
              aria-label={ET.notes}
              rows={2}
              value={form.notes}
              maxLength={1000}
              placeholder={ET.notesPlaceholder}
              onChange={e => set('notes', e.target.value)}
            />
          </div>
        </div>
        <DialogFooter className="flex-wrap gap-2 sm:justify-between">
          {inspection ? (
            confirmDel ? (
              <Button variant="destructive" disabled={busy} onClick={remove}>
                {ET.deleteConfirm}
              </Button>
            ) : (
              <Button variant="ghost" className="text-destructive" disabled={busy} onClick={() => setConfirmDel(true)}>
                <Trash2 className="mr-1.5 h-4 w-4" /> {ET.delete}
              </Button>
            )
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="outline" disabled={busy} onClick={onClose}>
              {ET.cancel}
            </Button>
            <Button disabled={busy} onClick={save}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {ET.save}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Sekcja „Badania i dozór” na karcie jednego sprzętu (pojazd, narzędzie / maszyna). */
export function EquipmentInspectionsCard({ companyId, subject }: { companyId: string; subject: Subject }) {
  const { data, error, reload } = useInspections(companyId, subject)
  const canEdit = useCanEdit(companyId)
  const [dialog, setDialog] = useState<EquipmentInspection | 'new' | null>(null)
  const today = todayIso()
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <HardHat className="h-4 w-4" /> {ET.cardTitle}
        </CardTitle>
        {canEdit && (
          <Button size="sm" variant="outline" onClick={() => setDialog('new')}>
            <Plus className="mr-1 h-4 w-4" /> {ET.add}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {error ? (
          <p className="text-sm text-muted-foreground">{error}</p>
        ) : !data ? (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        ) : data.inspections.length ? (
          data.inspections.map(i => (
            <InspectionRow
              key={i.id}
              i={i}
              today={today}
              operators={data.operators[i.id]}
              showSubject={false}
              canEdit={canEdit}
              onEdit={() => setDialog(i)}
            />
          ))
        ) : (
          <p className="text-sm text-muted-foreground">{ET.emptySubject}</p>
        )}
      </CardContent>
      {dialog && data && (
        <InspectionDialog
          companyId={companyId}
          inspection={dialog === 'new' ? null : dialog}
          subjects={data.subjects}
          fixedSubject={subject}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null)
            reload()
          }}
        />
      )}
    </Card>
  )
}

/** Firma → „Badania sprzętu”: wszystkie badania i dozór sprzętu firmy z terminami. */
export function EquipmentInspectionsPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id ?? null
  const { data, error, reload } = useInspections(companyId)
  const canEdit = useCanEdit(companyId)
  const [dialog, setDialog] = useState<EquipmentInspection | 'new' | null>(null)
  const [q, setQ] = useState('')
  const [only, setOnly] = useState<'all' | 'soon'>('all')
  const today = todayIso()
  const list = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (data?.inspections ?? []).filter(i => {
      if (only === 'soon' && !['expiring', 'expired'].includes(inspectionStatus(i.dueDate, today))) return false
      return (
        !t ||
        [i.subjectName, i.registryNumber, i.inspector, ET.kinds[i.kind]].some(f =>
          String(f ?? '')
            .toLowerCase()
            .includes(t),
        )
      )
    })
  }, [data, q, only, today])
  const soon = (data?.inspections ?? []).filter(i => inspectionStatus(i.dueDate, today) === 'expiring').length
  const late = (data?.inspections ?? []).filter(i => inspectionStatus(i.dueDate, today) === 'expired').length

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <HardHat className="h-6 w-6" /> {ET.title}
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">{ET.intro}</p>
        </div>
        {canEdit && data && (
          <Button onClick={() => setDialog('new')}>
            <Plus className="mr-1.5 h-4 w-4" /> {ET.add}
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            aria-label={ET.search}
            className="pl-8"
            value={q}
            placeholder={ET.search}
            onChange={e => setQ(e.target.value)}
          />
        </div>
        <select
          aria-label="Pokaż"
          className={`${selectCls} w-auto`}
          value={only}
          onChange={e => setOnly(e.target.value as 'all' | 'soon')}
        >
          <option value="all">{ET.allSubjects}</option>
          <option value="soon">
            {ET.status.expiring} / {ET.status.expired}
          </option>
        </select>
      </div>
      {data && <p className="text-sm text-muted-foreground">{ET.counts(data.inspections.length, soon, late)}</p>}
      <Card>
        <CardContent className="pt-2">
          {error ? (
            <p className="py-4 text-sm text-muted-foreground">{error}</p>
          ) : !data ? (
            <Loader2 className="my-4 h-5 w-5 animate-spin text-muted-foreground" />
          ) : list.length ? (
            list.map(i => (
              <InspectionRow
                key={i.id}
                i={i}
                today={today}
                operators={data.operators[i.id]}
                showSubject
                canEdit={canEdit}
                onEdit={() => setDialog(i)}
              />
            ))
          ) : (
            <p className="py-4 text-sm text-muted-foreground">{ET.empty}</p>
          )}
        </CardContent>
      </Card>
      {dialog && data && companyId && (
        <InspectionDialog
          companyId={companyId}
          inspection={dialog === 'new' ? null : dialog}
          subjects={data.subjects}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null)
            reload()
          }}
        />
      )}
    </div>
  )
}
