'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Camera,
  ClipboardCheck,
  FileText,
  Loader2,
  NotebookPen,
  Plus,
  Trash2,
  Truck,
} from 'lucide-react'
import { toast } from 'sonner'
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
import { DIARY_KINDS, type DiaryEntry, type DiaryKind } from '@/lib/construction/core'
import { CONSTR_TZ, DIARY_T, fmtDate } from '@/lib/construction/texts'
import { shrinkImage } from '@/components/przechowalnia/shrink'

/** Serwer przyjmuje ok. 4,5 MB w jednym żądaniu: zdjęcia idą paczkami do 3,8 MB (pierwsza z wpisem, reszta dopinana). */
const BATCH_BYTES = 3_800_000

const KIND_ICON: Record<DiaryKind, typeof Camera> = {
  progress: Camera,
  problem: AlertTriangle,
  delivery: Truck,
  inspection: ClipboardCheck,
  note: NotebookPen,
}
const KIND_TONE: Record<DiaryKind, string> = {
  progress: 'bg-indigo-100 text-indigo-900 dark:bg-indigo-900/40 dark:text-indigo-100',
  problem: 'bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-100',
  delivery: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100',
  inspection: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100',
  note: 'bg-muted text-foreground',
}
const todayLocal = () => new Date().toLocaleDateString('sv-SE', { timeZone: CONSTR_TZ })

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || `Błąd ${res.status}`)
  return json as T
}

/**
 * Dziennik budowy w karcie projektu: zdjęcia i wpisy całego zespołu (panel, WhatsApp, czat MiSKi),
 * pogrupowane po dniach, z etapem budżetu. Osobno od wpisów pracowników z modułu „Pracownicy na budowach”.
 */
export function ProjectDiary({ projectId }: { projectId: string }) {
  const [stages, setStages] = useState<{ id: string; name: string }[]>([])
  const [entries, setEntries] = useState<DiaryEntry[] | null>(null)
  const [needsMigration, setNeedsMigration] = useState(false)
  const [more, setMore] = useState(true)
  const [onlyPhotos, setOnlyPhotos] = useState(false)
  const [form, setForm] = useState<{
    entry_date: string
    kind: DiaryKind
    text: string
    budget_line_id: string
  } | null>(null)
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      const r = await call<{ needsMigration: boolean; entries: DiaryEntry[]; stages?: { id: string; name: string }[] }>(
        `/api/projects/${projectId}/diary`,
      )
      setNeedsMigration(r.needsMigration)
      setStages(r.stages ?? [])
      setEntries(r.entries)
      setMore(r.entries.length >= 40)
    } catch (e) {
      toast.error((e as Error).message)
      setEntries([])
    }
  }, [projectId])
  useEffect(() => {
    load()
  }, [load])

  const loadMore = async () => {
    const last = entries?.[entries.length - 1]
    if (!last) return
    try {
      const r = await call<{ entries: DiaryEntry[] }>(`/api/projects/${projectId}/diary?before=${last.entry_date}`)
      setEntries(prev => [...(prev ?? []), ...r.entries.filter(e => !(prev ?? []).some(p => p.id === e.id))])
      setMore(r.entries.length >= 40)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const days = useMemo(() => {
    const m = new Map<string, DiaryEntry[]>()
    for (const e of entries ?? []) {
      if (onlyPhotos && !e.files.length) continue
      m.set(e.entry_date, [...(m.get(e.entry_date) ?? []), e])
    }
    return [...m.entries()]
  }, [entries, onlyPhotos])
  const stageName = (id: string | null) => stages.find(s => s.id === id)?.name ?? null

  const save = async () => {
    if (!form) return
    if (!form.text.trim() && !files.length) return toast.error(DIARY_T.textOrPhoto)
    setBusy(true)
    try {
      const small = await Promise.all(files.map(f => shrinkImage(f)))
      const tooBig = small.find(f => f.size > BATCH_BYTES)
      if (tooBig) throw new Error(`${tooBig.name}: ${DIARY_T.tooBig}`)
      const batches: File[][] = []
      for (const f of small) {
        const last = batches[batches.length - 1]
        if (last && last.reduce((s, x) => s + x.size, 0) + f.size <= BATCH_BYTES) last.push(f)
        else batches.push([f])
      }
      const fd = new FormData()
      fd.set('entry_date', form.entry_date)
      fd.set('kind', form.kind)
      fd.set('text', form.text)
      fd.set('budget_line_id', form.budget_line_id)
      for (const f of batches[0] ?? []) fd.append('files', f)
      const { entry } = await call<{ entry: DiaryEntry }>(`/api/projects/${projectId}/diary`, {
        method: 'POST',
        body: fd,
      })
      for (const b of batches.slice(1)) {
        const more = new FormData()
        for (const f of b) more.append('files', f)
        await call(`/api/projects/${projectId}/diary/${entry.id}`, { method: 'PATCH', body: more })
      }
      toast.success(DIARY_T.saved)
      setForm(null)
      setFiles([])
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id: string) => {
    if (!window.confirm(DIARY_T.deleteConfirm)) return
    try {
      await call(`/api/projects/${projectId}/diary/${id}`, { method: 'DELETE' })
      toast.success(DIARY_T.deleted)
      setEntries(prev => (prev ?? []).filter(e => e.id !== id))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">{DIARY_T.title}</h2>
          <p className="max-w-3xl text-xs text-muted-foreground">{DIARY_T.intro}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border p-0.5 text-sm">
            {[
              [false, DIARY_T.filterAll],
              [true, DIARY_T.filterPhotos],
            ].map(([v, label]) => (
              <button
                key={String(v)}
                type="button"
                className={`rounded px-2.5 py-1 ${onlyPhotos === v ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                onClick={() => setOnlyPhotos(v as boolean)}
              >
                {label as string}
              </button>
            ))}
          </div>
          <Button
            size="sm"
            disabled={needsMigration}
            onClick={() => setForm({ entry_date: todayLocal(), kind: 'progress', text: '', budget_line_id: '' })}
          >
            <Plus className="mr-2 h-4 w-4" /> {DIARY_T.add}
          </Button>
        </div>
      </div>

      {needsMigration ? (
        <p className="rounded-lg border p-4 text-sm text-muted-foreground">{DIARY_T.needsMigration}</p>
      ) : entries === null ? (
        <div className="h-24 animate-pulse rounded-lg border bg-muted/30" />
      ) : !days.length ? (
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{DIARY_T.empty}</p>
      ) : (
        <div className="space-y-4 rounded-lg border p-3">
          {days.map(([day, list]) => (
            <div key={day} className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{fmtDate(day)}</div>
              {list.map(e => {
                const Icon = KIND_ICON[e.kind] ?? NotebookPen
                const stage = stageName(e.budget_line_id)
                return (
                  <div key={e.id} className="flex gap-3 rounded-md border bg-background p-2.5">
                    <span
                      className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${KIND_TONE[e.kind] ?? KIND_TONE.note}`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                        <span className="font-medium text-foreground">{DIARY_T.kinds[e.kind]}</span>
                        {stage && <Badge variant="outline">{stage}</Badge>}
                        {e.author_name && <span>· {e.author_name}</span>}
                        <span>· {DIARY_T.sources[e.source] ?? e.source}</span>
                      </div>
                      {e.text && <p className="whitespace-pre-wrap text-sm">{e.text}</p>}
                      {e.files.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {e.files.map(f =>
                            f.mime.startsWith('image/') ? (
                              <a key={f.url} href={f.url} target="_blank" rel="noreferrer" className="block">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={f.url}
                                  alt={DIARY_T.kinds[e.kind]}
                                  loading="lazy"
                                  className="h-24 w-24 rounded-md border object-cover"
                                />
                              </a>
                            ) : (
                              <a
                                key={f.url}
                                href={f.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex h-24 w-24 flex-col items-center justify-center gap-1 rounded-md border text-xs text-muted-foreground hover:text-foreground"
                              >
                                <FileText className="h-6 w-6" />
                                <span className="w-20 truncate text-center">{f.name}</span>
                              </a>
                            ),
                          )}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="self-start text-muted-foreground hover:text-destructive"
                      onClick={() => remove(e.id)}
                      aria-label={DIARY_T.deleteConfirm}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )
              })}
            </div>
          ))}
          {more && (
            <Button variant="ghost" size="sm" onClick={loadMore}>
              {DIARY_T.showMore}
            </Button>
          )}
        </div>
      )}

      <Dialog open={!!form} onOpenChange={o => !o && !busy && setForm(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{DIARY_T.dialog}</DialogTitle>
            <DialogDescription>{DIARY_T.intro}</DialogDescription>
          </DialogHeader>
          {form && (
            <div className="grid gap-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>{DIARY_T.fDate}</Label>
                  <Input
                    aria-label={DIARY_T.fDate}
                    type="date"
                    max={todayLocal()}
                    value={form.entry_date}
                    onChange={e => setForm({ ...form, entry_date: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label>{DIARY_T.fKind}</Label>
                  <select
                    aria-label={DIARY_T.fKind}
                    className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                    value={form.kind}
                    onChange={e => setForm({ ...form, kind: e.target.value as DiaryKind })}
                  >
                    {DIARY_KINDS.map(k => (
                      <option key={k} value={k}>
                        {DIARY_T.kinds[k]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {stages.length > 0 && (
                <div className="space-y-1">
                  <Label>{DIARY_T.fStage}</Label>
                  <select
                    aria-label={DIARY_T.fStage}
                    className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                    value={form.budget_line_id}
                    onChange={e => setForm({ ...form, budget_line_id: e.target.value })}
                  >
                    <option value="">{DIARY_T.noStage}</option>
                    {stages.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="space-y-1">
                <Label>{DIARY_T.fText}</Label>
                <Textarea
                  aria-label={DIARY_T.fText}
                  rows={4}
                  placeholder={DIARY_T.fTextPh}
                  value={form.text}
                  onChange={e => setForm({ ...form, text: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{DIARY_T.fPhotos}</Label>
                <Input
                  aria-label={DIARY_T.fPhotos}
                  ref={fileRef}
                  type="file"
                  multiple
                  accept="image/*,application/pdf"
                  onChange={e => setFiles(Array.from(e.target.files ?? []).slice(0, 12))}
                />
                <p className="text-xs text-muted-foreground">
                  {files.length ? DIARY_T.photos(files.length) : DIARY_T.fPhotosHint}
                </p>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setForm(null)}>
              {DIARY_T.cancel}
            </Button>
            <Button disabled={busy} onClick={save}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {DIARY_T.save}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
