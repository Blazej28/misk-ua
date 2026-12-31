'use client'

import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { DocThumb, type ThumbDoc } from '@/components/documents/doc-thumb'

/**
 * Po najechaniu myszką pokazuje obok duży, czytelny podgląd dokumentu
 * (zdjęcie albo pierwsza strona PDF) – bez otwierania pliku. Tylko na większym ekranie.
 */
export function DocHoverPreview({
  doc,
  children,
  label,
  className = '',
}: {
  doc: ThumbDoc
  children: ReactNode
  label?: string
  className?: string
}) {
  const [pos, setPos] = useState<{ left: number; top: number; w: number } | null>(null)

  const show = (el: HTMLElement) => {
    if (typeof window === 'undefined' || window.innerWidth < 768 || !doc.fileUrl) return
    const r = el.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    // Strona A4 ma proporcje ~1:1,41 – szerokość tak, żeby cała strona zmieściła się w oknie.
    const w = Math.round(Math.max(280, Math.min(600, (vh - 72) / 1.41, vw * 0.45)))
    const left = r.right + 12 + w <= vw - 8 ? r.right + 12 : Math.max(8, r.left - 12 - w)
    const top = Math.max(8, Math.min(r.top - 16, vh - (w * 1.41 + 56)))
    setPos({ left, top, w })
  }

  return (
    <div className={className} onMouseEnter={e => show(e.currentTarget)} onMouseLeave={() => setPos(null)}>
      {children}
      {pos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="pointer-events-none fixed z-[70] rounded-xl border bg-background p-2 shadow-2xl print:hidden"
            style={{ left: pos.left, top: pos.top, width: pos.w }}
          >
            <DocThumb doc={doc} width={pos.w - 16} fit="contain" className="min-h-[200px] w-full" />
            {label && <p className="mt-1.5 truncate px-0.5 text-[12px] text-muted-foreground">{label}</p>}
          </div>,
          document.body,
        )}
    </div>
  )
}
