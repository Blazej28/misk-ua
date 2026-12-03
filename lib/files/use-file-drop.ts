'use client'

import { useRef, useState, type DragEvent } from 'react'

/** Czy przeciągany jest plik z dysku (a nie np. zaznaczony tekst). Safari podaje typ „Files”. */
export function isFileDrag(e: { dataTransfer: DataTransfer | null }): boolean {
  const types = e.dataTransfer?.types
  return !!types && Array.from(types).includes('Files')
}

/**
 * Obsługa „przeciągnij i upuść” pliku z dysku na pole wyboru pliku.
 * Działa też w Safari: `preventDefault` w dragenter/dragover jest wymagany, inaczej Safari
 * otwiera upuszczony plik zamiast przekazać go stronie.
 */
export function useFileDrop(onFiles: (files: File[]) => void, opts: { disabled?: boolean } = {}) {
  const depth = useRef(0)
  const [dragging, setDragging] = useState(false)

  const bind = {
    onDragEnter: (e: DragEvent) => {
      if (!isFileDrag(e)) return
      e.preventDefault()
      e.stopPropagation()
      depth.current += 1
      if (!opts.disabled) setDragging(true)
    },
    onDragOver: (e: DragEvent) => {
      if (!isFileDrag(e)) return
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = opts.disabled ? 'none' : 'copy'
    },
    onDragLeave: (e: DragEvent) => {
      if (!isFileDrag(e)) return
      e.preventDefault()
      depth.current = Math.max(0, depth.current - 1)
      if (!depth.current) setDragging(false)
    },
    onDrop: (e: DragEvent) => {
      if (!isFileDrag(e)) return
      e.preventDefault()
      e.stopPropagation()
      depth.current = 0
      setDragging(false)
      if (opts.disabled) return
      const files = Array.from(e.dataTransfer.files ?? [])
      if (files.length) onFiles(files)
    },
  }

  return { dragging, bind }
}
