'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, FileUp, History, Loader2, Pencil, Plus, ShieldAlert, Stamp, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { StampPdfDialog, type StampInfo, type StampSource } from '@/components/stamps/stamp-pdf-dialog'
import { loadImage, prepareStamp } from '@/lib/stamps/image'
import { ST } from '@/lib/stamps/texts'

type Stamp = StampInfo & { allowed_user_ids?: string[] }
type Member = { user_id: string; name: string; email: string; role: string }
type Use = { id: string; created_at: string; who: string; stamps: string[]; source_name: string | null; result_kind: string; file_name: string | null }

const CHECKER = 'bg-[repeating-conic-gradient(#e2e8f0_0_25%,#fff_0_50%)] bg-[length:14px_14px]'

/** Ustawienia → „Pieczątki i podpisy”: skany pieczątek i podpisów odręcznych, kto może ich używać, podpisywanie PDF i historia. */
export default function StampsSettingsPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [stamps, setStamps] = useState<Stamp[] | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [canManage, setCanManage] = useState(false)
  const [me, setMe] = useState('')
  const [missing, setMissing] = useState<string | null>(null)
  const [imgs, setImgs] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState<Stamp | 'new' | null>(null)
  const [source, setSource] = useState<StampSource | null>(null)
  const [uses, setUses] = useState<Use[]>([])
  const pdfInput = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    if (!companyId) return
    const r = await fetch(`/api/stamps?companyId=${encodeURIComponent(companyId)}`)
    const j = await r.json().catch(() => ({}))
    if (!r.ok) {
      setStamps([])
      return toast.error(j.error || ST.errSave)
    }
    setStamps(j.stamps ?? [])
    setMembers(j.members ?? [])
    setCanManage(!!j.canManage)
    setMe(j.me ?? '')
    setMissing(j.missing ? j.error : null)
    fetch(`/api/stamps/history?companyId=${encodeURIComponent(companyId)}`)
      .then(x => x.json())
      .then(h => setUses(h.uses ?? []))
      .catch(() => undefined)
  }, [companyId])

  useEffect(() => {
    setStamps(null)
    load()
  }, [load])

  // obrazy (tylko przez API z kontrolą dostępu)
  useEffect(() => {
    const urls: string[] = []
    let off = false
    Promise.all(
      (stamps ?? []).map(async s => {
        const r = await fetch(`/api/stamps/${s.id}/image`)
        if (!r.ok) return [s.id, ''] as const
        const u = URL.createObjectURL(await r.blob())
        urls.push(u)
        return [s.id, u] as const
      }),
    ).then(list => !off && setImgs(Object.fromEntries(list)))
    return () => {
      off = true
      urls.forEach(u => URL.revokeObjectURL(u))
    }
  }, [stamps])

  const remove = async (s: Stamp) => {
    if (!window.confirm(ST.removeConfirm)) return
    const r = await fetch(`/api/stamps/${s.id}`, { method: 'DELETE' })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) return toast.error(j.error || ST.errSave)
    toast.success(ST.removed)
    load()
  }

  const usable = (stamps ?? []).filter(s => s.can_use)

  return (
    <div className="flex-1 space-y-6 p-6">
      <div>
        <Link href="/settings" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="mr-1 h-4 w-4" /> {ST.back}
        </Link>
        <h1 className="mt-2 flex items-center gap-2 text-3xl font-bold tracking-tight">
          <Stamp className="h-7 w-7" /> {ST.title}
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{ST.intro}</p>
      </div>

      <div className="flex max-w-3xl items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{ST.legalNote}</span>
      </div>

      {!companyId ? (
        <p className="text-sm text-muted-foreground">{ST.pickCompany}</p>
      ) : stamps === null ? (
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      ) : (
        <>
          {missing && <p className="text-sm text-red-600">{missing}</p>}
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
              <div>
                <CardTitle className="text-lg">{ST.title}</CardTitle>
                <CardDescription>{canManage ? ST.whoCanUseHint : ST.onlyAdmins}</CardDescription>
              </div>
              {canManage && (
                <Button onClick={() => setEditing('new')} disabled={!!missing}>
                  <Plus className="mr-2 h-4 w-4" /> {ST.add}
                </Button>
              )}
            </CardHeader>
            <CardContent>
              {stamps.length === 0 ? (
                <p className="text-sm text-muted-foreground">{canManage ? ST.none : ST.noneForMe}</p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {stamps.map(s => (
                    <div key={s.id} className="flex flex-col gap-2 rounded-lg border p-3">
                      <div className={`flex h-28 items-center justify-center rounded ${CHECKER}`}>
                        {imgs[s.id] ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={imgs[s.id]} alt={s.label} className="max-h-24 max-w-[90%] object-contain" />
                        ) : (
                          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                        )}
                      </div>
                      <div className="text-sm">
                        <div className="font-medium">{s.label}</div>
                        <div className="text-muted-foreground">
                          {ST.kinds[s.kind]}
                          {s.person_name ? ` · ${s.person_name}` : ''}
                          {s.person_function ? `, ${s.person_function}` : ''}
                        </div>
                        {canManage && s.allowed_user_ids && (
                          <div className="text-xs text-muted-foreground">
                            {ST.whoCanUse}:{' '}
                            {s.allowed_user_ids.length === 1 && s.allowed_user_ids[0] === me
                              ? ST.onlyMe
                              : s.allowed_user_ids.map(id => members.find(m => m.user_id === id)?.name ?? '—').join(', ') || '—'}
                          </div>
                        )}
                      </div>
                      {canManage && (
                        <div className="mt-auto flex gap-2">
                          <Button variant="outline" size="sm" onClick={() => setEditing(s)}>
                            <Pencil className="mr-1 h-3.5 w-3.5" /> {ST.edit}
                          </Button>
                          <Button variant="ghost" size="sm" className="text-red-600" onClick={() => remove(s)}>
                            <Trash2 className="mr-1 h-3.5 w-3.5" /> {ST.remove}
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{ST.signPdf}</CardTitle>
              <CardDescription>{ST.signPdfHint}</CardDescription>
            </CardHeader>
            <CardContent>
              <input
                ref={pdfInput}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={e => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (!f) return
                  if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') return toast.error(ST.onlyPdf)
                  setSource({ kind: 'upload', file: f })
                }}
              />
              <Button onClick={() => pdfInput.current?.click()} disabled={!usable.length}>
                <FileUp className="mr-2 h-4 w-4" /> {ST.choosePdf}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <History className="h-5 w-5" /> {ST.history}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {uses.length === 0 ? (
                <p className="text-sm text-muted-foreground">{ST.historyEmpty}</p>
              ) : (
                <ul className="divide-y text-sm">
                  {uses.map(u => (
                    <li key={u.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2">
                      <span className="min-w-0">
                        <span className="font-medium">{u.file_name || u.source_name}</span>
                        <span className="block text-xs text-muted-foreground">{u.stamps.join(', ')}</span>
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {ST.historyRow(u.who, new Date(u.created_at).toLocaleString(ST.locale, { dateStyle: 'short', timeStyle: 'short' }))}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {editing && companyId && (
        <StampEditor
          companyId={companyId}
          stamp={editing === 'new' ? null : editing}
          image={editing === 'new' ? null : imgs[editing.id]}
          members={members}
          me={me}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            load()
          }}
        />
      )}
      {source && companyId && <StampPdfDialog companyId={companyId} source={source} onClose={() => setSource(null)} onDone={() => load()} />}
    </div>
  )
}

function StampEditor({
  companyId,
  stamp,
  image,
  members,
  me,
  onClose,
  onSaved,
}: {
  companyId: string
  stamp: Stamp | null
  image: string | null
  members: Member[]
  me: string
  onClose: () => void
  onSaved: () => void
}) {
  const [kind, setKind] = useState(stamp?.kind ?? 'stamp')
  const [label, setLabel] = useState(stamp?.label ?? '')
  const [person, setPerson] = useState(stamp?.person_name ?? '')
  const [fn, setFn] = useState(stamp?.person_function ?? '')
  const [width, setWidth] = useState(String(stamp?.width_mm ?? 40))
  const [allowed, setAllowed] = useState<string[]>(stamp?.allowed_user_ids ?? (me ? [me] : []))
  const [src, setSrc] = useState<HTMLImageElement | null>(null)
  const [level, setLevel] = useState(35)
  const [prepared, setPrepared] = useState<{ blob: Blob; url: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!src) return
    let off = false
    let url: string | null = null
    const t = setTimeout(async () => {
      const p = await prepareStamp(src, level)
      if (off) return p && URL.revokeObjectURL(p.url)
      url = p?.url ?? null
      setPrepared(p)
    }, 120)
    return () => {
      off = true
      clearTimeout(t)
      if (url) URL.revokeObjectURL(url)
    }
  }, [src, level])

  const save = async () => {
    setSaving(true)
    try {
      let r: Response
      if (stamp) {
        r = await fetch(`/api/stamps/${stamp.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ label, person_name: person, person_function: fn, width_mm: Number(width), allowed_user_ids: allowed }),
        })
      } else {
        if (!prepared) throw new Error(ST.errImage)
        const fd = new FormData()
        fd.append('companyId', companyId)
        fd.append('kind', kind)
        fd.append('label', label)
        fd.append('person_name', person)
        fd.append('person_function', fn)
        fd.append('width_mm', width)
        fd.append('allowed', JSON.stringify(allowed))
        fd.append('file', prepared.blob, 'pieczatka.png')
        r = await fetch('/api/stamps', { method: 'POST', body: fd })
      }
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || ST.errSave)
      toast.success(ST.saved)
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const preview = stamp ? image : prepared?.url

  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{stamp ? stamp.label : ST.addTitle}</DialogTitle>
          {!stamp && <DialogDescription>{ST.fileHint}</DialogDescription>}
        </DialogHeader>
        <div className="space-y-4">
          {!stamp && (
            <>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={async e => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (!f) return
                  try {
                    setSrc(await loadImage(f))
                  } catch {
                    toast.error(ST.errImage)
                  }
                }}
              />
              <Button variant="outline" onClick={() => fileRef.current?.click()}>
                <Upload className="mr-2 h-4 w-4" /> {ST.chooseFile}
              </Button>
            </>
          )}
          {preview && (
            <div>
              <div className="mb-1 text-xs text-muted-foreground">{ST.preview}</div>
              <div className={`flex h-40 items-center justify-center rounded border ${CHECKER}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={preview} alt="" className="max-h-36 max-w-[95%] object-contain" />
              </div>
            </div>
          )}
          {!stamp && src && (
            <div className="space-y-2">
              <Label>{ST.removeBg}</Label>
              <Slider value={[level]} min={0} max={100} step={1} onValueChange={v => setLevel(v[0])} />
              <p className="text-xs text-muted-foreground">{ST.removeBgHint}</p>
            </div>
          )}
          {!stamp && (
            <div className="space-y-1">
              <Label>{ST.kind}</Label>
              <Select value={kind} onValueChange={setKind}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(ST.kinds).map(([k, v]) => (
                    <SelectItem key={k} value={k}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1">
            <Label>{ST.label}</Label>
            <Input value={label} onChange={e => setLabel(e.target.value)} placeholder={ST.labelPh} maxLength={120} />
          </div>
          {kind !== 'stamp' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>{ST.person}</Label>
                <Input value={person} onChange={e => setPerson(e.target.value)} placeholder={ST.personPh} maxLength={120} />
              </div>
              <div className="space-y-1">
                <Label>{ST.fn}</Label>
                <Input value={fn} onChange={e => setFn(e.target.value)} placeholder={ST.fnPh} maxLength={120} />
              </div>
            </div>
          )}
          <div className="space-y-1">
            <Label>{ST.width}</Label>
            <Input type="number" min={10} max={150} value={width} onChange={e => setWidth(e.target.value)} className="w-28" />
          </div>
          <div className="space-y-2">
            <Label>{ST.whoCanUse}</Label>
            <p className="text-xs text-muted-foreground">{ST.whoCanUseHint}</p>
            <div className="max-h-48 space-y-1 overflow-y-auto rounded border p-2">
              {members.map(m => (
                <label key={m.user_id} className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox
                    checked={allowed.includes(m.user_id)}
                    onCheckedChange={c => setAllowed(a => (c ? [...new Set([...a, m.user_id])] : a.filter(x => x !== m.user_id)))}
                  />
                  <span>{m.name}</span>
                  {m.email && <span className="truncate text-xs text-muted-foreground">{m.email}</span>}
                </label>
              ))}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            {ST.cancel}
          </Button>
          <Button onClick={save} disabled={saving || (!stamp && !prepared)}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {ST.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
