'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Download,
  ExternalLink,
  FileSignature,
  Loader2,
  PenLine,
  Plus,
  Reply,
  Settings2,
  ShieldAlert,
  Stamp,
  Upload,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { appendUploadFile } from '@/lib/storage/staged-upload'
import { StampEditor, type StampMember } from '@/components/stamps/stamp-editor'
import { ST } from '@/lib/stamps/texts'
import { openSigner } from '@/lib/gov/open-signer'

export type StampSource =
  { kind: 'document' | 'hr_document'; id: string; name: string } | { kind: 'upload'; file: File }

export interface StampInfo {
  id: string
  kind: string
  label: string
  person_name: string | null
  person_function: string | null
  width_px: number | null
  height_px: number | null
  width_mm: number
  can_use?: boolean
}

export interface StampResult {
  kind: 'document' | 'hr_document'
  id: string
  url: string | null
  name: string
  /** Wgrano plik z podpisem elektronicznym (Profil Zaufany / eID / Дія) do tego dokumentu. */
  eSigned?: boolean
  signedUrl?: string | null
  signedName?: string | null
  signedMime?: string | null
}

type Item = { key: string; stampId: string; page: number; x: number; y: number; w: number; h: number }
type PageInfo = { w: number; h: number } // punkty PDF (1/72 cala) po obrocie, jak na ekranie

const MM = 72 / 25.4
const PDFJS_WORKER = '/pdfjs/pdf.worker.min.mjs'

/** Okno „Podpisz pieczątką / podpisem”: podgląd stron PDF, wstawianie i przeciąganie pieczątek, zapis nowej wersji na serwerze. */
export function StampPdfDialog({
  companyId,
  source,
  onClose,
  onDone,
  onReply,
}: {
  companyId: string
  source: StampSource
  onClose: () => void
  onDone?: (r: StampResult) => void
  /** Dokument z maila: drugi przycisk „Zapisz i dodaj do odpowiedzi do wszystkich”. */
  onReply?: (r: StampResult) => void
}) {
  const [stamps, setStamps] = useState<StampInfo[] | null>(null)
  const [imgUrls, setImgUrls] = useState<Record<string, string>>({})
  const [pages, setPages] = useState<PageInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [saving, setSaving] = useState(false)
  const [canManage, setCanManage] = useState(false)
  const [allCount, setAllCount] = useState(0)
  const [members, setMembers] = useState<StampMember[]>([])
  const [me, setMe] = useState('')
  const [editor, setEditor] = useState<'upload' | 'draw' | null>(null)
  const [reload, setReload] = useState(0)
  const [esign, setEsign] = useState(false)
  /** Dokument, który trafi do podpisu elektronicznego (po zapisaniu pieczątek – nowa wersja). */
  const [esignTarget, setEsignTarget] = useState<StampResult | null>(null)
  const [esignBusy, setEsignBusy] = useState<'download' | 'upload' | null>(null)
  const esignInput = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const pageRefs = useRef<(HTMLDivElement | null)[]>([])
  const canvasRefs = useRef<(HTMLCanvasElement | null)[]>([])
  const pdfRef = useRef<{ getPage: (n: number) => Promise<unknown>; destroy: () => Promise<void> } | null>(null)

  // pieczątki, którymi mogę podpisywać
  useEffect(() => {
    let off = false
    const urls: string[] = []
    fetch(`/api/stamps?companyId=${encodeURIComponent(companyId)}`)
      .then(r => r.json())
      .then(async (j: { stamps?: StampInfo[]; canManage?: boolean; members?: StampMember[]; me?: string }) => {
        if (!off) {
          setCanManage(!!j.canManage)
          setAllCount((j.stamps ?? []).length)
          setMembers(j.members ?? [])
          setMe(j.me ?? '')
        }
        const list = (j.stamps ?? []).filter(s => s.can_use)
        const map: Record<string, string> = {}
        await Promise.all(
          list.map(async s => {
            const r = await fetch(`/api/stamps/${s.id}/image`)
            if (r.ok) {
              const u = URL.createObjectURL(await r.blob())
              urls.push(u)
              map[s.id] = u
            }
          }),
        )
        if (!off) {
          setImgUrls(map)
          setStamps(list.filter(s => map[s.id]))
        }
      })
      .catch(() => !off && setStamps([]))
    return () => {
      off = true
      urls.forEach(u => URL.revokeObjectURL(u))
    }
  }, [companyId, reload])

  // PDF: wczytanie i podgląd stron (pdf.js w przeglądarce)
  useEffect(() => {
    let off = false
    ;(async () => {
      try {
        const data =
          source.kind === 'upload'
            ? new Uint8Array(await source.file.arrayBuffer())
            : await fetch(`/api/stamps/source?kind=${source.kind}&id=${encodeURIComponent(source.id)}`).then(
                async r => {
                  if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error || ST.pdfError)
                  return new Uint8Array(await r.arrayBuffer())
                },
              )
        const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
        pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER
        const pdf = await pdfjs.getDocument({ data, isEvalSupported: false }).promise
        if (off) return void pdf.destroy()
        pdfRef.current = pdf as never
        const info: PageInfo[] = []
        for (let i = 1; i <= pdf.numPages; i++) {
          const vp = (await pdf.getPage(i)).getViewport({ scale: 1 })
          info.push({ w: vp.width, h: vp.height })
        }
        if (!off) setPages(info)
      } catch (e) {
        if (!off)
          setError(
            (e as Error).message && (e as Error).message !== 'Failed to fetch' ? (e as Error).message : ST.pdfError,
          )
      } finally {
        if (!off) setLoading(false)
      }
    })()
    return () => {
      off = true
      pdfRef.current?.destroy().catch(() => undefined)
      pdfRef.current = null
    }
  }, [source])

  // rysowanie stron, gdy są już elementy canvas
  useEffect(() => {
    const pdf = pdfRef.current
    if (!pdf || !pages.length) return
    let off = false
    ;(async () => {
      for (let i = 0; i < pages.length && !off; i++) {
        const canvas = canvasRefs.current[i]
        const box = pageRefs.current[i]
        if (!canvas || !box) continue
        const page = (await pdf.getPage(i + 1)) as {
          getViewport: (o: { scale: number }) => { width: number; height: number }
          render: (o: { canvasContext: CanvasRenderingContext2D; viewport: unknown; canvas: HTMLCanvasElement }) => {
            promise: Promise<void>
          }
        }
        const cssW = box.clientWidth
        const scale = (cssW / pages[i].w) * Math.min(2, window.devicePixelRatio || 1)
        const vp = page.getViewport({ scale })
        canvas.width = Math.floor(vp.width)
        canvas.height = Math.floor(vp.height)
        const ctx = canvas.getContext('2d')
        if (ctx) await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise.catch(() => undefined)
      }
    })()
    return () => {
      off = true
    }
  }, [pages])

  /** Strona najbardziej widoczna w oknie (tam trafia nowa pieczątka). */
  const visiblePage = () => {
    const sc = scrollRef.current
    if (!sc) return 0
    const top = sc.getBoundingClientRect().top
    const mid = top + sc.clientHeight / 2
    let best = 0
    let bestDist = Infinity
    pageRefs.current.forEach((el, i) => {
      if (!el) return
      const r = el.getBoundingClientRect()
      const dist = mid < r.top ? r.top - mid : mid > r.bottom ? mid - r.bottom : 0
      if (dist < bestDist) {
        bestDist = dist
        best = i
      }
    })
    return best
  }

  const insert = (s: StampInfo) => {
    if (!pages.length) return
    const page = visiblePage()
    const pg = pages[page]
    const ratio = (s.height_px ?? 1) / (s.width_px ?? 1)
    let w = Math.min(0.9, (Number(s.width_mm) * MM) / pg.w)
    let h = (w * pg.w * ratio) / pg.h
    if (h > 0.9) {
      h = 0.9
      w = (h * pg.h) / ratio / pg.w
    }
    // środek widocznej części strony (pieczątka pojawia się tam, gdzie użytkownik patrzy), lekko w prawo
    const sc = scrollRef.current?.getBoundingClientRect()
    const pr = pageRefs.current[page]?.getBoundingClientRect()
    let cy = 0.75
    if (sc && pr && pr.height > 0) {
      const top = Math.max(sc.top, pr.top)
      const bottom = Math.min(sc.bottom, pr.bottom)
      if (bottom > top) cy = ((top + bottom) / 2 - pr.top) / pr.height
    }
    const shift = items.filter(i => i.page === page).length * 0.03
    const x = Math.min(1 - w, 0.55 + shift)
    const y = Math.min(1 - h, cy - h / 2 + shift)
    setItems(list => [
      ...list,
      { key: Math.random().toString(36).slice(2), stampId: s.id, page, x: Math.max(0, x), y: Math.max(0, y), w, h },
    ])
  }

  const drag = useCallback(
    (e: React.PointerEvent, key: string, mode: 'move' | 'resize') => {
      e.preventDefault()
      e.stopPropagation()
      const item = items.find(i => i.key === key)
      const box = item ? pageRefs.current[item.page] : null
      if (!item || !box) return
      const rect = box.getBoundingClientRect()
      const start = { px: e.clientX, py: e.clientY, ...item }
      const pg = pages[item.page]
      const ratio = (item.h * pg.h) / (item.w * pg.w)
      const target = e.currentTarget as HTMLElement
      target.setPointerCapture(e.pointerId)
      const move = (ev: PointerEvent) => {
        const dx = (ev.clientX - start.px) / rect.width
        const dy = (ev.clientY - start.py) / rect.height
        setItems(list =>
          list.map(i => {
            if (i.key !== key) return i
            if (mode === 'move') {
              return {
                ...i,
                x: Math.min(1 - i.w, Math.max(0, start.x + dx)),
                y: Math.min(1 - i.h, Math.max(0, start.y + dy)),
              }
            }
            let w = Math.max(0.03, start.w + dx)
            w = Math.min(w, 1 - start.x)
            let h = (w * pg.w * ratio) / pg.h
            if (start.y + h > 1) {
              h = 1 - start.y
              w = (h * pg.h) / ratio / pg.w
            }
            return { ...i, w, h }
          }),
        )
      }
      const up = () => {
        target.removeEventListener('pointermove', move)
        target.removeEventListener('pointerup', up)
        target.removeEventListener('pointercancel', up)
      }
      target.addEventListener('pointermove', move)
      target.addEventListener('pointerup', up)
      target.addEventListener('pointercancel', up)
    },
    [items, pages],
  )

  /** Zapisuje PDF z pieczątkami na serwerze (nowa wersja, oryginał zostaje). */
  const save = async (): Promise<StampResult> => {
    const placements = items.map(({ stampId, page, x, y, w, h }) => ({ stampId, page, x, y, w, h }))
    let res: Response
    if (source.kind === 'upload') {
      const fd = new FormData()
      fd.append('companyId', companyId)
      fd.append('placements', JSON.stringify(placements))
      await appendUploadFile(fd, companyId, source.file)
      res = await fetch('/api/stamps/apply', { method: 'POST', body: fd })
    } else {
      res = await fetch('/api/stamps/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: { kind: source.kind, id: source.id }, placements }),
      })
    }
    const j = (await res.json().catch(() => ({}))) as { error?: string; result?: StampResult }
    if (!res.ok || !j.result) throw new Error(j.error || ST.errSave)
    return j.result
  }

  const apply = async (then?: 'reply') => {
    if (!items.length) return toast.error(ST.nothingPlaced)
    setSaving(true)
    try {
      const r = await save()
      toast.success(ST.done, {
        description: r.kind === 'hr_document' ? ST.doneHr : ST.doneDoc,
        action: r.url ? { label: ST.openResult, onClick: () => window.open(r.url!, '_blank', 'noopener') } : undefined,
      })
      onDone?.(r)
      if (then === 'reply') onReply?.(r)
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  // Podpis elektroniczny: 1) pobierz PDF (z pieczątkami, jeśli wstawione) i otwórz usługę państwową, 2) podpisz, 3) wgraj podpisany plik
  const esignDownload = async () => {
    if (source.kind !== 'document') return
    setEsignBusy('download')
    try {
      let target = esignTarget
      if (items.length && !target) {
        target = await save()
        setEsignTarget(target)
        setItems([])
        onDone?.(target)
      }
      const id = target?.id ?? source.id
      const name = target?.name ?? source.name
      const r = await fetch(`/api/stamps/source?kind=document&id=${encodeURIComponent(id)}`)
      if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error || ST.errNoFile)
      const url = URL.createObjectURL(await r.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = /\.pdf$/i.test(name) ? name : `${name}.pdf`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
      openSigner(ST.eSign.serviceUrl)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setEsignBusy(null)
    }
  }

  const esignUpload = async (file: File) => {
    if (source.kind !== 'document') return
    const ext = (file.name.split('.').pop() ?? '').toLowerCase()
    if (!(ST.eSign.exts as readonly string[]).includes(ext)) return toast.error(ST.eSign.errType)
    if (file.size > 25 * 1024 * 1024) return toast.error(ST.eSign.errTooBig)
    setEsignBusy('upload')
    try {
      const id = esignTarget?.id ?? source.id
      const fd = new FormData()
      await appendUploadFile(fd, companyId, file)
      const res = await fetch(`/api/documents/${encodeURIComponent(id)}/e-signature`, { method: 'POST', body: fd })
      const j = (await res.json().catch(() => ({}))) as { error?: string; result?: StampResult }
      if (!res.ok || !j.result) throw new Error(j.error || ST.errSave)
      toast.success(ST.eSign.done)
      onDone?.(j.result)
      onClose()
    } catch (e) {
      toast.error((e as Error).message, { duration: 10000 })
    } finally {
      setEsignBusy(null)
    }
  }

  const byId = new Map((stamps ?? []).map(s => [s.id, s]))
  const name = source.kind === 'upload' ? source.file.name : source.name

  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="flex h-[92vh] max-w-[min(1100px,96vw)] flex-col gap-3 p-4 sm:max-w-[min(1100px,96vw)]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Stamp className="h-5 w-5" /> {ST.dlgTitle}
          </DialogTitle>
          <DialogDescription className="truncate">{name}</DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-3 md:flex-row">
          <aside className="flex shrink-0 flex-col gap-2 md:w-60">
            <p className="text-xs text-muted-foreground">{ST.dlgHelp}</p>
            {stamps === null ? (
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            ) : stamps.length === 0 ? (
              canManage ? (
                <div className="space-y-2 rounded-md border border-dashed p-3 text-sm">
                  <p className="text-muted-foreground">{allCount ? ST.notSharedWithMe : ST.addHereHint}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => setEditor('draw')}>
                      <PenLine className="mr-1.5 h-4 w-4" /> {ST.modeDraw}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setEditor('upload')}>
                      <Upload className="mr-1.5 h-4 w-4" /> {ST.modeUpload}
                    </Button>
                  </div>
                  {allCount > 0 && (
                    <a
                      href="/settings/pieczatki"
                      target="_blank"
                      rel="noopener"
                      className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                    >
                      <Settings2 className="h-3 w-3" /> {ST.manageLink}
                    </a>
                  )}
                </div>
              ) : (
                <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">{ST.noneForMe}</p>
              )
            ) : (
              <div className="flex gap-2 overflow-x-auto md:flex-col md:overflow-y-auto">
                {stamps.map(s => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => insert(s)}
                    disabled={!pages.length}
                    className="flex min-w-40 items-center gap-2 rounded-md border p-2 text-left hover:border-primary hover:bg-muted disabled:opacity-50"
                  >
                    <span className="flex h-12 w-16 shrink-0 items-center justify-center rounded bg-[repeating-conic-gradient(#f1f5f9_0_25%,#fff_0_50%)] bg-[length:12px_12px]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={imgUrls[s.id]} alt="" className="max-h-11 max-w-[60px] object-contain" />
                    </span>
                    <span className="min-w-0 text-xs">
                      <span className="block truncate font-medium">{s.label}</span>
                      <span className="block truncate text-muted-foreground">
                        {s.person_function || ST.kinds[s.kind]}
                      </span>
                      <span className="text-primary">+ {ST.insert}</span>
                    </span>
                  </button>
                ))}
                {canManage && (
                  <button
                    type="button"
                    onClick={() => setEditor('upload')}
                    className="flex min-w-40 items-center gap-1.5 rounded-md border border-dashed p-2 text-xs text-primary hover:bg-muted"
                  >
                    <Plus className="h-3.5 w-3.5" /> {ST.addHere}
                  </button>
                )}
              </div>
            )}
            {source.kind === 'document' && ST.eSign && (
              <div className="rounded-md border border-primary/30 bg-primary/5 p-2 text-xs">
                <div className="mb-1 flex items-center gap-1.5 font-semibold">
                  <FileSignature className="h-3.5 w-3.5 text-primary" /> {ST.eSign.title}
                </div>
                <p className="mb-2 text-muted-foreground">{ST.eSign.hint}</p>
                <Button size="sm" variant="outline" className="w-full" onClick={() => setEsign(true)}>
                  <FileSignature className="mr-1.5 h-4 w-4" /> {ST.eSign.button}
                </Button>
              </div>
            )}
            <div className="mt-auto flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-[11px] leading-snug text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{ST.legalNote}</span>
            </div>
          </aside>
          <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto rounded-md bg-muted/50 p-3">
            {loading ? (
              <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" /> {ST.loadingPdf}
              </div>
            ) : error ? (
              <p className="p-6 text-center text-sm text-red-600">{error}</p>
            ) : (
              <div className="mx-auto flex max-w-[800px] flex-col gap-4">
                {pages.map((pg, i) => (
                  <div key={i}>
                    <div className="mb-1 text-center text-xs text-muted-foreground">{ST.page(i + 1, pages.length)}</div>
                    <div
                      ref={el => {
                        pageRefs.current[i] = el
                      }}
                      className="relative w-full touch-none select-none bg-white shadow"
                      style={{ aspectRatio: `${pg.w} / ${pg.h}` }}
                    >
                      <canvas
                        ref={el => {
                          canvasRefs.current[i] = el
                        }}
                        className="absolute inset-0 h-full w-full"
                      />
                      {items
                        .filter(it => it.page === i)
                        .map(it => (
                          <div
                            key={it.key}
                            className="group absolute cursor-move outline outline-1 outline-dashed outline-primary/70 hover:outline-2"
                            style={{
                              left: `${it.x * 100}%`,
                              top: `${it.y * 100}%`,
                              width: `${it.w * 100}%`,
                              height: `${it.h * 100}%`,
                            }}
                            onPointerDown={e => drag(e, it.key, 'move')}
                            title={byId.get(it.stampId)?.label}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={imgUrls[it.stampId]}
                              alt=""
                              draggable={false}
                              className="pointer-events-none h-full w-full"
                            />
                            <button
                              type="button"
                              aria-label={ST.removeItem}
                              title={ST.removeItem}
                              onPointerDown={e => e.stopPropagation()}
                              onClick={() => setItems(list => list.filter(x => x.key !== it.key))}
                              className="absolute -right-3 -top-3 flex h-6 w-6 items-center justify-center rounded-full bg-red-600 text-white shadow"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                            <span
                              onPointerDown={e => drag(e, it.key, 'resize')}
                              className="absolute -bottom-2 -right-2 h-4 w-4 cursor-nwse-resize rounded-sm border-2 border-white bg-primary shadow"
                            />
                          </div>
                        ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
          <span className="mr-auto text-sm text-muted-foreground">{ST.placed(items.length)}</span>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            {ST.cancel}
          </Button>
          {onReply && (
            <Button
              variant="outline"
              onClick={() => apply('reply')}
              disabled={saving || !items.length}
              title={ST.applyReplyHint}
            >
              <Reply className="mr-2 h-4 w-4" />
              {ST.applyReply}
            </Button>
          )}
          <Button onClick={() => apply()} disabled={saving || !items.length}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Stamp className="mr-2 h-4 w-4" />}
            {saving ? ST.applying : ST.apply}
          </Button>
        </div>
      </DialogContent>
      {editor && (
        <StampEditor
          companyId={companyId}
          stamp={null}
          image={null}
          members={members}
          me={me}
          initialMode={editor}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null)
            setStamps(null)
            setReload(n => n + 1)
          }}
        />
      )}
      {esign && source.kind === 'document' && (
        <Dialog open onOpenChange={o => !o && !esignBusy && setEsign(false)}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <FileSignature className="h-5 w-5 text-primary" /> {ST.eSign.button}
              </DialogTitle>
              <DialogDescription>{ST.eSign.hint}</DialogDescription>
            </DialogHeader>
            <ol className="space-y-3 text-sm">
              <li className="rounded-lg border p-3">
                <div className="mb-1 font-semibold">1. {ST.eSign.stepDownload}</div>
                {items.length > 0 && !esignTarget && (
                  <p className="mb-2 text-xs text-muted-foreground">{ST.eSign.stepDownloadHint}</p>
                )}
                <Button size="sm" variant="outline" onClick={esignDownload} disabled={!!esignBusy}>
                  {esignBusy === 'download' ? (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="mr-1.5 h-4 w-4" />
                  )}
                  {ST.eSign.stepDownload}
                </Button>
              </li>
              <li className="rounded-lg border p-3">
                <div className="mb-1 font-semibold">2. {ST.eSign.stepOpen}</div>
                <p className="mb-2 text-xs text-muted-foreground">{ST.eSign.stepOpenHint}</p>
                <Button size="sm" variant="outline" asChild>
                  <a href={ST.eSign.serviceUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="mr-1.5 h-4 w-4" /> {ST.eSign.stepOpen}
                  </a>
                </Button>
              </li>
              <li className="rounded-lg border p-3">
                <div className="mb-1 font-semibold">3. {ST.eSign.stepUpload}</div>
                <p className="mb-2 text-xs text-muted-foreground">{ST.eSign.stepUploadHint}</p>
                <input
                  ref={esignInput}
                  type="file"
                  accept={ST.eSign.accept}
                  className="hidden"
                  onChange={e => {
                    const f = e.target.files?.[0]
                    e.target.value = ''
                    if (f) void esignUpload(f)
                  }}
                />
                <Button size="sm" onClick={() => esignInput.current?.click()} disabled={!!esignBusy}>
                  {esignBusy === 'upload' ? (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="mr-1.5 h-4 w-4" />
                  )}
                  {esignBusy === 'upload' ? ST.eSign.uploading : ST.eSign.stepUpload}
                </Button>
              </li>
            </ol>
            <div className="flex justify-end">
              <Button variant="ghost" onClick={() => setEsign(false)} disabled={!!esignBusy}>
                <ArrowLeft className="mr-1.5 h-4 w-4" /> {ST.eSign.back}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </Dialog>
  )
}
