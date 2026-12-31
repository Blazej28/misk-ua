'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, BadgeCheck, ExternalLink, Loader2, Pencil, Plus, Search, Sparkles, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { useCompanyAccess } from '@/lib/use-company-access'
import { DocumentsPageTabs } from '@/components/nav/page-tabs'
import { Card, CardContent } from '@/components/ui/card'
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { appendUploadFile } from '@/lib/storage/staged-upload'
import {
  LICENSE_TYPES,
  daysBetween,
  dmy,
  licenseStatus,
  type CompanyLicense,
  type LicenseDocument,
  type LicenseStatus,
  type LicenseType,
} from '@/lib/licenses/core'
import { LICENSE_COUNTRY, LT } from '@/lib/licenses/texts'

type Form = {
  name: string
  type: LicenseType
  number: string
  issuer: string
  validFrom: string
  validUntil: string
  notes: string
}
const EMPTY: Form = { name: '', type: 'other', number: '', issuer: '', validFrom: '', validUntil: '', notes: '' }

const STATUS_CLASS: Record<LicenseStatus, string> = {
  valid: 'bg-green-100 text-green-800 dark:bg-green-950/50 dark:text-green-300',
  expiring: 'bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200',
  expired: 'bg-red-100 text-red-800 dark:bg-red-950/50 dark:text-red-300',
  indefinite: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
}

const todayIso = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: LICENSE_COUNTRY.timeZone,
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
  if (!res.ok || j.success === false || j.error) throw new Error(j.error || LT.errSave)
  return j as T
}

/** Moje dokumenty → zakładka „Licencje”: licencje, koncesje, zezwolenia i uprawnienia firmy z ważnością i przypomnieniami. */
export function LicensesPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id ?? null
  const access = useCompanyAccess(companyId)
  const [licenses, setLicenses] = useState<CompanyLicense[] | null>(null)
  const [docs, setDocs] = useState<LicenseDocument[]>([])
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<CompanyLicense | 'new' | null>(null)
  const [filling, setFilling] = useState<string | null>(null)
  const today = todayIso()

  const load = useCallback(async () => {
    if (!companyId) return
    try {
      const r = await send<{ licenses: CompanyLicense[]; documents: LicenseDocument[] }>(
        `/api/licencje?company_id=${encodeURIComponent(companyId)}`,
        'GET',
      )
      setLicenses(r.licenses)
      setDocs(r.documents)
      setError(null)
    } catch (e) {
      setError((e as Error).message || LT.errLoad)
      setLicenses([])
    }
  }, [companyId])

  useEffect(() => {
    setLicenses(null)
    void load()
  }, [load])

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (licenses ?? []).filter(
      l => !t || [l.name, l.number, l.issuer, LT.types[l.type]].some(f => (f ?? '').toLowerCase().includes(t)),
    )
  }, [licenses, q])
  const soon = (licenses ?? []).filter(l => licenseStatus(l.validUntil, today) === 'expiring').length

  const fill = async (d: LicenseDocument) => {
    if (!companyId) return
    setFilling(d.id)
    const tid = toast.loading(LT.reading)
    try {
      const r = await send<{ message: string }>('/api/licencje', 'POST', { company_id: companyId, document_id: d.id })
      toast.success(r.message, { id: tid })
      await load()
    } catch (e) {
      toast.error((e as Error).message, { id: tid })
    } finally {
      setFilling(null)
    }
  }

  if (!activeCompany || licenses === null) {
    return (
      <div className="space-y-5">
        <DocumentsPageTabs />
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </div>
    )
  }

  const noAccess = !!access?.ownOnly

  return (
    <div className="space-y-5">
      <DocumentsPageTabs />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <BadgeCheck className="h-6 w-6" /> {LT.title}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{LT.intro}</p>
        </div>
        {!noAccess && (
          <Button onClick={() => setEditing('new')}>
            <Plus className="mr-1 h-4 w-4" /> {LT.add}
          </Button>
        )}
      </div>

      {(error || noAccess) && (
        <p className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {noAccess ? LT.noAccess : error}
        </p>
      )}

      {!noAccess && docs.length > 0 && (
        <Card className="border-dashed">
          <CardContent className="space-y-2 p-4">
            <div className="font-medium">{LT.docsTitle}</div>
            <p className="text-sm text-muted-foreground">{LT.docsHint}</p>
            {docs.map(d => (
              <div
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm"
              >
                <a
                  href={d.fileUrl ?? '#'}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-w-0 items-center gap-1.5 truncate hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{d.fileName}</span>
                </a>
                <Button size="sm" variant="outline" disabled={!!filling} onClick={() => fill(d)}>
                  {filling === d.id ? (
                    <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="mr-1 h-3.5 w-3.5" />
                  )}
                  {LT.docsFill}
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {!noAccess && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full max-w-sm">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input value={q} onChange={e => setQ(e.target.value)} placeholder={LT.search} className="pl-8" />
            </div>
            {licenses.length > 0 && (
              <span className="text-sm text-muted-foreground">{LT.counts(licenses.length, soon)}</span>
            )}
          </div>

          {shown.length === 0 ? (
            <Card>
              <CardContent className="p-6 text-center text-sm text-muted-foreground">{LT.empty}</CardContent>
            </Card>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {shown.map(l => (
                <LicenseCard key={l.id} license={l} today={today} onEdit={() => setEditing(l)} />
              ))}
            </div>
          )}
        </>
      )}

      {editing && companyId && (
        <LicenseDialog
          companyId={companyId}
          license={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            void load()
          }}
        />
      )}
    </div>
  )
}

function LicenseCard({ license: l, today, onEdit }: { license: CompanyLicense; today: string; onEdit: () => void }) {
  const st = licenseStatus(l.validUntil, today)
  const left = l.validUntil ? daysBetween(today, l.validUntil) : null
  return (
    <Card>
      <CardContent className="space-y-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="font-semibold leading-snug">{l.name}</div>
            <div className="text-xs text-muted-foreground">{LT.types[l.type]}</div>
          </div>
          <Badge className={STATUS_CLASS[st]}>{LT.status[st]}</Badge>
        </div>
        <div className="space-y-0.5 text-sm">
          <div>
            {LT.number}: <span className="font-medium">{l.number || LT.noNumber}</span>
          </div>
          {l.issuer && (
            <div>
              {LT.issuer}: <span className="font-medium">{l.issuer}</span>
            </div>
          )}
          {(l.validFrom || l.validUntil) && (
            <div>
              {[l.validFrom ? LT.from(dmy(l.validFrom)) : '', l.validUntil ? LT.until(dmy(l.validUntil)) : '']
                .filter(Boolean)
                .join(' ')}
              {left !== null && (
                <span className={st === 'valid' ? 'text-muted-foreground' : 'font-medium'}>
                  {' · '}
                  {left >= 0 ? LT.daysLeft(left) : LT.expiredAgo(-left)}
                </span>
              )}
            </div>
          )}
          {l.notes && <div className="whitespace-pre-line text-muted-foreground">{l.notes}</div>}
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {l.fileUrl && (
            <Button size="sm" variant="outline" asChild>
              <a href={l.fileUrl} target="_blank" rel="noreferrer">
                <ExternalLink className="mr-1 h-3.5 w-3.5" /> {LT.openFile}
              </a>
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={onEdit}>
            <Pencil className="mr-1 h-3.5 w-3.5" /> {LT.edit}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function LicenseDialog({
  companyId,
  license,
  onClose,
  onSaved,
}: {
  companyId: string
  license: CompanyLicense | null
  onClose: () => void
  onSaved: () => void
}) {
  const [form, setForm] = useState<Form>(() =>
    license
      ? {
          name: license.name,
          type: license.type,
          number: license.number ?? '',
          issuer: license.issuer ?? '',
          validFrom: license.validFrom ?? '',
          validUntil: license.validUntil ?? '',
          notes: license.notes ?? '',
        }
      : EMPTY,
  )
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm(f => ({ ...f, [k]: v }))
  const body = {
    company_id: companyId,
    name: form.name,
    type: form.type,
    number: form.number,
    issuer: form.issuer,
    valid_from: form.validFrom,
    valid_until: form.validUntil,
    notes: form.notes,
  }

  /** Plik idzie przez „Dodaj dokument” (rodzaj „Licencja”): jest w Moich dokumentach, a MiSKa odczytuje z niego dane. */
  const upload = async (
    f: File,
    licenseId: string | null,
  ): Promise<{ licenseId: string | null; message: string | null }> => {
    const fd = new FormData()
    await appendUploadFile(fd, companyId, f)
    fd.append('companyId', companyId)
    fd.append('documentType', 'license')
    if (licenseId) fd.append('licenseId', licenseId)
    const fields: [string, string][] = [
      ['licenseName', form.name],
      ['licenseType', form.type === 'other' && !license ? '' : form.type],
      ['licenseNumber', form.number],
      ['licenseIssuer', form.issuer],
      ['licenseValidFrom', form.validFrom],
      ['licenseValidUntil', form.validUntil],
      ['licenseNotes', form.notes],
    ]
    for (const [k, v] of fields) if (v.trim()) fd.append(k, v.trim())
    const res = await fetch('/api/documents/upload', { method: 'POST', body: fd })
    const j = await res.json().catch(() => ({}))
    if (!res.ok || !j.success) throw new Error(j.error || LT.errSave)
    if (j.warning) toast.warning(j.warning)
    return { licenseId: j.licenseId ?? null, message: j.policyMessage ?? null }
  }

  const save = async () => {
    if (!form.name.trim() && !file) return toast.error(LT.errName)
    setBusy(true)
    try {
      if (!license) {
        if (file) {
          const r = await upload(file, null)
          toast.success(r.message || LT.saved)
        } else {
          const r = await send<{ reminded: boolean }>('/api/licencje', 'POST', body)
          toast.success(r.reminded ? LT.savedReminders : LT.saved)
        }
      } else {
        if (file) await upload(file, license.id)
        // dane z formularza mają ostatnie słowo (także po odczycie nowego pliku)
        const r = await send<{ reminded: boolean }>('/api/licencje', 'PATCH', { ...body, id: license.id })
        toast.success(r.reminded ? LT.savedReminders : LT.saved)
      }
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!license) return
    setBusy(true)
    try {
      await send(`/api/licencje?company_id=${encodeURIComponent(companyId)}&id=${license.id}`, 'DELETE')
      toast.success(LT.deleted)
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={o => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{license ? LT.edit : LT.add}</DialogTitle>
          <DialogDescription>{LT.fileHint}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>{license ? LT.fileReplace : LT.file}</Label>
            {license?.fileUrl && (
              <a
                href={license.fileUrl}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 text-xs text-muted-foreground hover:underline"
              >
                <ExternalLink className="h-3 w-3" /> {LT.fileCurrent}: {license.fileName}
              </a>
            )}
            <Input
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              onChange={e => setFile(e.target.files?.[0] ?? null)}
            />
            <p className="text-xs text-muted-foreground">{LT.inDocuments}</p>
          </div>
          <div className="space-y-1">
            <Label>{LT.name}</Label>
            <Input
              aria-label={LT.name}
              value={form.name}
              onChange={e => set('name', e.target.value)}
              placeholder={LT.namePlaceholder}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{LT.type}</Label>
              <Select value={form.type} onValueChange={v => set('type', v as LicenseType)}>
                <SelectTrigger aria-label={LT.type}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LICENSE_TYPES.map(t => (
                    <SelectItem key={t} value={t}>
                      {LT.types[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{LT.number}</Label>
              <Input aria-label={LT.number} value={form.number} onChange={e => set('number', e.target.value)} />
            </div>
          </div>
          <div className="space-y-1">
            <Label>{LT.issuer}</Label>
            <Input
              aria-label={LT.issuer}
              value={form.issuer}
              onChange={e => set('issuer', e.target.value)}
              placeholder={LT.issuerPlaceholder}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{LT.validFrom}</Label>
              <Input
                aria-label={LT.validFrom}
                type="date"
                value={form.validFrom}
                onChange={e => set('validFrom', e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>{LT.validUntil}</Label>
              <Input
                aria-label={LT.validUntil}
                type="date"
                value={form.validUntil}
                onChange={e => set('validUntil', e.target.value)}
              />
              <p className="text-xs text-muted-foreground">{LT.validUntilHint}</p>
            </div>
          </div>
          <div className="space-y-1">
            <Label>{LT.notes}</Label>
            <Textarea
              aria-label={LT.notes}
              rows={2}
              value={form.notes}
              onChange={e => set('notes', e.target.value)}
              placeholder={LT.notesPlaceholder}
            />
          </div>
        </div>
        <DialogFooter className="flex-wrap gap-2 sm:justify-between">
          {license ? (
            confirmDel ? (
              <div className="flex items-center gap-2 text-sm">
                <span>{LT.deleteConfirm}</span>
                <Button size="sm" variant="destructive" disabled={busy} onClick={remove}>
                  {LT.delete}
                </Button>
              </div>
            ) : (
              <Button variant="ghost" className="text-red-600" disabled={busy} onClick={() => setConfirmDel(true)}>
                <Trash2 className="mr-1 h-4 w-4" /> {LT.delete}
              </Button>
            )
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="outline" disabled={busy} onClick={onClose}>
              {LT.cancel}
            </Button>
            <Button disabled={busy} onClick={save}>
              {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              {LT.save}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
