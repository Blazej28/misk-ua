'use client'

import { useEffect } from 'react'
import { isFileDrag } from '@/lib/files/use-file-drop'

/**
 * Plik upuszczony obok pola „przeciągnij tutaj” nie może otwierać się w karcie zamiast aplikacji.
 * Safari w takiej sytuacji przechodzi na adres pliku z dysku i pokazuje błąd „plik nie istnieje”.
 * Pola, które przyjmują pliki, obsługują zdarzenie wcześniej (stopPropagation), więc tu trafia tylko reszta strony.
 */
export function FileDropGuard() {
  useEffect(() => {
    const block = (e: DragEvent) => {
      if (!isFileDrag(e) || e.defaultPrevented) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'none'
    }
    window.addEventListener('dragover', block)
    window.addEventListener('drop', block)
    return () => {
      window.removeEventListener('dragover', block)
      window.removeEventListener('drop', block)
    }
  }, [])
  return null
}
