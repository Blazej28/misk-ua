'use client'

import { useEffect, useRef, useState } from 'react'
import { Eraser, Loader2, PenLine, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import type { StampInfo } from '@/components/stamps/stamp-pdf-dialog'
import { loadImage, prepareStamp } from '@/lib/stamps/image'
import { ST } from '@/lib/stamps/texts'

export type StampMember = { user_id: string; name: string; email: string; role: string }
type Stamp = StampInfo & { allowed_user_ids?: string[] }

export const CHECKER = 'bg-[repeating-conic-gradient(#e2e8f0_0_25%,#fff_0_50%)] bg-[length:14px_14px]'

/** Ramka do narysowania podpisu myszką / palcem; po każdej kresce oddaje obraz (PNG z przezroczystym tłem). */
function SignaturePad({ onChange }: { onChange: (img: HTMLImageElement | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const last = useRef<{ x: number; y: number } | null>(null)
  const dirty = useRef(false)

  useEffect(() => {
    const c = ref.current
    if (!c) return
    const r = c.getBoundingClientRect()
    const dpr = Math.min(3, window.devicePixelRatio || 1)
    c.width = Math.round(r.width * dpr)
    c.height = Math.round(r.height * dpr)
    const ctx = c.getContext('2d')
    if (ctx) {
      ctx.scale(dpr, dpr)
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.strokeStyle = '#0b1f5c'
      ctx.lineWidth = 2.6
    }
  }, [])

  const pos = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const emit = () => {
    const c = ref.current
    if (!c || !dirty.current) return onChange(null)
    c.toBlob(async b => {
      if (!b) return
      try {
        onChange(await loadImage(b))
      } catch {
        onChange(null)
      }
    }, 'image/png')
  }
  const clear = () => {
    const c = ref.current
    c?.getContext('2d')?.clearRect(0, 0, c.width, c.height)
    dirty.current = false
    onChange(null)
  }

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">{ST.drawHint}</p>
      <canvas
        ref={ref}
        className="h-44 w-full touch-none rounded-md border-2 border-dashed bg-white"
        onPointerDown={e => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drawing.current = true
          last.current = pos(e)
          const ctx = ref.current?.getContext('2d')
          if (ctx) {
            ctx.beginPath()
            ctx.arc(last.current.x, last.current.y, 1.2, 0, Math.PI * 2)
            ctx.fillStyle = '#0b1f5c'
            ctx.fill()
          }
          dirty.current = true
        }}
        onPointerMove={e => {
          if (!drawing.current || !last.current) return
          const p = pos(e)
          const ctx = ref.current?.getContext('2d')
          if (ctx) {
            ctx.beginPath()
            ctx.moveTo(last.current.x, last.current.y)
            ctx.lineTo(p.x, p.y)
            ctx.stroke()
          }
          last.current = p
        }}
        onPointerUp={() => {
          drawing.current = false
          last.current = null
          emit()
        }}
        onPointerCancel={() => {
          drawing.current = false
          last.current = null
        }}
      />
      <Button type="button" variant="ghost" size="sm" onClick={clear}>
        <Eraser className="mr-1 h-3.5 w-3.5" /> {ST.drawClear}
      </Button>
    </div>
  )
}

/** Nowa pieczątka / podpis (skan albo narysowany) albo zmiana istniejącej – Ustawienia → „Pieczątki i podpisy” i okno podpisywania. */
export function StampEditor({
  companyId,
  stamp,
  image,
  members,
  me,
  onClose,
  onSaved,
  initialMode = 'upload',
}: {
  companyId: string
  stamp: Stamp | null
  image: string | null
  members: StampMember[]
  me: string
  onClose: () => void
  onSaved: (stamp?: Stamp) => void
  /** Od razu tryb „Narysuj podpis” (np. z okna podpisywania). */
  initialMode?: 'upload' | 'draw'
}) {
  const [mode, setMode] = useState<'upload' | 'draw'>(initialMode)
  const [kind, setKind] = useState(stamp?.kind ?? (initialMode === 'draw' ? 'signature' : 'stamp'))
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
          body: JSON.stringify({
            label,
            person_name: person,
            person_function: fn,
            width_mm: Number(width),
            allowed_user_ids: allowed,
          }),
        })
      } else {
        if (!prepared) throw new Error(mode === 'draw' ? ST.drawEmpty : ST.errImage)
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
      onSaved(j.stamp)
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
          {!stamp && <DialogDescription>{mode === 'draw' ? ST.drawHint : ST.fileHint}</DialogDescription>}
        </DialogHeader>
        <div className="space-y-4">
          {!stamp && (
            <div className="flex gap-2">
              <Button
                type="button"
                variant={mode === 'upload' ? 'default' : 'outline'}
                size="sm"
                onClick={() => (setMode('upload'), setSrc(null), setPrepared(null))}
              >
                <Upload className="mr-1.5 h-4 w-4" /> {ST.modeUpload}
              </Button>
              <Button
                type="button"
                variant={mode === 'draw' ? 'default' : 'outline'}
                size="sm"
                onClick={() => {
                  setMode('draw')
                  setSrc(null)
                  setPrepared(null)
                  if (kind === 'stamp') setKind('signature')
                }}
              >
                <PenLine className="mr-1.5 h-4 w-4" /> {ST.modeDraw}
              </Button>
            </div>
          )}
          {!stamp && mode === 'draw' && (
            <SignaturePad onChange={img => (img ? setSrc(img) : (setSrc(null), setPrepared(null)))} />
          )}
          {!stamp && mode === 'upload' && (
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
          {preview && mode === 'upload' && (
            <div>
              <div className="mb-1 text-xs text-muted-foreground">{ST.preview}</div>
              <div className={`flex h-40 items-center justify-center rounded border ${CHECKER}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={preview} alt="" className="max-h-36 max-w-[95%] object-contain" />
              </div>
            </div>
          )}
          {!stamp && src && mode === 'upload' && (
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
                <SelectTrigger aria-label={ST.kind}>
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
            <Input
              aria-label={ST.label}
              value={label}
              onChange={e => setLabel(e.target.value)}
              placeholder={ST.labelPh}
              maxLength={120}
            />
          </div>
          {kind !== 'stamp' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>{ST.person}</Label>
                <Input
                  aria-label={ST.person}
                  value={person}
                  onChange={e => setPerson(e.target.value)}
                  placeholder={ST.personPh}
                  maxLength={120}
                />
              </div>
              <div className="space-y-1">
                <Label>{ST.fn}</Label>
                <Input
                  aria-label={ST.fn}
                  value={fn}
                  onChange={e => setFn(e.target.value)}
                  placeholder={ST.fnPh}
                  maxLength={120}
                />
              </div>
            </div>
          )}
          <div className="space-y-1">
            <Label>{ST.width}</Label>
            <Input
              aria-label={ST.width}
              type="number"
              min={10}
              max={150}
              value={width}
              onChange={e => setWidth(e.target.value)}
              className="w-28"
            />
          </div>
          <div className="space-y-2">
            <Label>{ST.whoCanUse}</Label>
            <p className="text-xs text-muted-foreground">{ST.whoCanUseHint}</p>
            <div className="max-h-48 space-y-1 overflow-y-auto rounded border p-2">
              {members.map(m => (
                <label key={m.user_id} className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox
                    checked={allowed.includes(m.user_id)}
                    onCheckedChange={c =>
                      setAllowed(a => (c ? [...new Set([...a, m.user_id])] : a.filter(x => x !== m.user_id)))
                    }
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
