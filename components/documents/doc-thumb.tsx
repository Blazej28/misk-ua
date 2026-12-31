'use client'

import { useEffect, useState } from 'react'
import { FileText, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

const PDFJS_WORKER = '/pdfjs/pdf.worker.min.mjs'
const IMAGE = /^image\/(jpe?g|png|webp|gif)$/i

export interface ThumbDoc {
  name: string
  mime: string
  fileUrl: string | null
}

export const isImageDoc = (d: ThumbDoc) => IMAGE.test(d.mime) || /\.(jpe?g|png|webp|gif)$/i.test(d.name)
export const isPdfDoc = (d: ThumbDoc) => d.mime === 'application/pdf' || /\.pdf$/i.test(d.name)

// Plik PDF pobierany raz na kartę – miniaturka i podgląd po najechaniu korzystają z tych samych bajtów.
const bytesCache = new Map<string, Promise<ArrayBuffer>>()
const renderCache = new Map<string, Promise<string>>()

function pdfBytes(url: string): Promise<ArrayBuffer> {
  let p = bytesCache.get(url)
  if (!p) {
    p = fetch(url).then(r => {
      if (!r.ok) throw new Error(String(r.status))
      return r.arrayBuffer()
    })
    p.catch(() => bytesCache.delete(url))
    bytesCache.set(url, p)
  }
  return p
}

/** Pierwsza strona PDF jako obraz (data URL) o zadanej szerokości. */
export function renderPdfPage(url: string, width: number): Promise<string> {
  const key = `${url}|${width}`
  let p = renderCache.get(key)
  if (!p) {
    p = (async () => {
      const data = new Uint8Array((await pdfBytes(url)).slice(0))
      const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
      pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER
      const pdf = await pdfjs.getDocument({ data, isEvalSupported: false }).promise
      try {
        const page = await pdf.getPage(1)
        const base = page.getViewport({ scale: 1 })
        const ratio = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1
        const vp = page.getViewport({ scale: (width / base.width) * ratio })
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(vp.width)
        canvas.height = Math.ceil(vp.height)
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('canvas')
        await page.render({ canvasContext: ctx, viewport: vp, canvas } as never).promise
        return canvas.toDataURL('image/jpeg', 0.82)
      } finally {
        void pdf.destroy()
      }
    })()
    p.catch(() => renderCache.delete(key))
    renderCache.set(key, p)
  }
  return p
}

/** Miniaturka dokumentu: zdjęcie wprost, PDF – pierwsza strona, inne pliki – ikona. */
export function DocThumb({
  doc,
  width,
  className = '',
  fit = 'cover',
}: {
  doc: ThumbDoc
  width: number
  className?: string
  /** 'contain' – cała strona bez przycinania (duży podgląd do czytania) */
  fit?: 'cover' | 'contain'
}) {
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const url = doc.fileUrl
  const image = isImageDoc(doc)
  const pdf = isPdfDoc(doc)

  useEffect(() => {
    setSrc(null)
    setFailed(false)
    if (!url || image || !pdf) return
    let off = false
    renderPdfPage(url, width)
      .then(s => !off && setSrc(s))
      .catch(() => !off && setFailed(true))
    return () => {
      off = true
    }
  }, [url, width, image, pdf])

  const box = cn('flex items-center justify-center overflow-hidden rounded-md border bg-white', className)
  const fitCls = fit === 'contain' ? 'object-contain object-top' : 'object-cover object-top'
  if (url && image && !failed) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" loading="lazy" onError={() => setFailed(true)} className={`${box} ${fitCls}`} />
  }
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" className={`${box} ${fitCls}`} />
  }
  return (
    <span className={cn(box, 'bg-muted text-muted-foreground')}>
      {url && pdf && !failed ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-5 w-5" />}
    </span>
  )
}
