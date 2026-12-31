'use client'

import { useEffect, useState } from 'react'
import { Loader2, Lock } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { KIND_LABELS } from '@/lib/hr/documents/kinds'
import { TW } from '@/lib/hr/documents/to-worker-texts'

interface WorkerRow {
  id: string
  first_name: string
  last_name: string
  position: string | null
  active?: boolean
  archived_at?: string | null
}

export interface ToWorkerSource {
  id: string
  name: string
  /** Kilka dokumentów naraz (np. załączniki z jednego maila) – ta sama osoba dla wszystkich */
  ids?: string[]
  /** Osoba proponowana przez MiSKę (imię i nazwisko w nazwie pliku) */
  suggestWorkerId?: string
}

/**
 * Moje dokumenty → ⋯ → „Dodaj do kartoteki pracownika”: wybór osoby z kartoteki i rodzaju dokumentu.
 * Kopia pliku trafia do dokumentów osoby w Kadrach (widzą je tylko osoby z dostępem do Kadr).
 * `onRemove` – po dodaniu usuń dokument z Moich dokumentów (pismo poufne zostaje tylko w kartotece).
 */
export function AddToWorkerDialog({
  companyId,
  source,
  onClose,
  onRemove,
  onSaved,
}: {
  companyId: string
  source: ToWorkerSource | null
  onClose: () => void
  /** Po dodaniu do kartoteki (imię i nazwisko osoby) */
  onSaved?: (who: string) => void
  onRemove?: (id: string) => Promise<void>
}) {
  const [workers, setWorkers] = useState<WorkerRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [workerId, setWorkerId] = useState('')
  const [kind, setKind] = useState('auto')
  const [remove, setRemove] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!source) return
    setWorkerId(source.suggestWorkerId ?? '')
    setKind('auto')
    setRemove(false)
    setError(null)
    if (workers) return
    fetch(`/api/hr/attendance/workers?companyId=${encodeURIComponent(companyId)}`)
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(r.status === 403 ? TW.noAccess : j.error || TW.noAccess)
        setWorkers((j.workers ?? []) as WorkerRow[])
      })
      .catch(e => setError(e instanceof Error ? e.message : TW.noAccess))
  }, [source, companyId, workers])

  const current = (w: WorkerRow) => w.active !== false && !w.archived_at
  const options = (workers ?? [])
    .slice()
    .sort((a, b) => Number(current(b)) - Number(current(a)))
    .map(w => ({
      value: w.id,
      label: `${w.last_name} ${w.first_name}${w.position ? ` · ${w.position}` : ''}${current(w) ? '' : ` (${TW.formerGroup.toLowerCase()})`}`,
      keywords: `${w.first_name} ${w.last_name}`,
      muted: !current(w),
    }))

  const save = async () => {
    if (!source || !workerId) return
    setSaving(true)
    try {
      const ids = source.ids?.length ? source.ids : [source.id]
      let j: {
        worker?: { first_name: string; last_name: string }
        file?: { id?: string }
        duplicate?: boolean
        error?: string
      } = {}
      for (const docId of ids) {
        const res = await fetch(`/api/documents/${docId}/to-worker`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ worker_id: workerId, kind }),
        })
        j = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(j.error || TW.errSave)
      }
      const who = j.worker ? `${j.worker.first_name} ${j.worker.last_name}` : ''
      const link = j.file?.id ? `/hr/documents?doc=${j.file.id}` : '/hr/documents'
      toast.success(j.duplicate ? TW.duplicate(who) : TW.done(who), {
        action: { label: TW.openFile, onClick: () => window.open(link, '_blank') },
        duration: 8000,
      })
      onSaved?.(who)
      if (remove && onRemove) for (const docId of source.ids?.length ? source.ids : [source.id]) await onRemove(docId)
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : TW.errSave)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={!!source} onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{TW.title}</DialogTitle>
          <DialogDescription>
            <span className="font-medium text-foreground">{source?.name}</span>
            <br />
            {TW.intro}
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p className="text-sm text-red-600">{error}</p>
        ) : !workers ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : !workers.length ? (
          <p className="text-sm text-muted-foreground">{TW.noWorkers}</p>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>{TW.worker}</Label>
              <SearchableSelect
                aria-label={TW.worker}
                options={options}
                value={workerId}
                onChange={v => setWorkerId(v)}
                placeholder={TW.workerPlaceholder}
                searchPlaceholder={TW.search}
              />
            </div>
            <div className="space-y-1.5">
              <Label>{TW.kind}</Label>
              <Select value={kind} onValueChange={setKind}>
                <SelectTrigger aria-label={TW.kind}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">{TW.kindAuto}</SelectItem>
                  {Object.entries(KIND_LABELS).map(([k, l]) => (
                    <SelectItem key={k} value={k}>
                      {l}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="flex gap-2 rounded-md bg-muted/60 p-2 text-xs text-muted-foreground">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {TW.privacy}
            </p>
            {onRemove && (
              <label className="flex cursor-pointer items-start gap-2 text-sm">
                <Checkbox checked={remove} onCheckedChange={v => setRemove(v === true)} className="mt-0.5" />
                <span>{TW.remove}</span>
              </label>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            {TW.cancel}
          </Button>
          <Button onClick={save} disabled={!workerId || saving || !!error}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {saving ? TW.saving : TW.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
