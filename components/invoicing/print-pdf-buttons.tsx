'use client'

import { useState, type RefObject } from 'react'
import { Download, Loader2, Printer } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { downloadElementPdf } from '@/lib/invoicing/element-pdf'
import { printWithFileName, safeFilePart } from '@/lib/invoicing/print-name'

/**
 * Dwa przyciski podglądu dokumentu: „Drukuj” (okno drukowania) i „Pobierz PDF”
 * (gotowy plik z widocznego dokumentu, bez okna drukowania), jak na stronie linku do faktury.
 */
export function PrintPdfButtons({
  target,
  fileName,
  size,
  primary = 'pdf',
}: {
  /** Element z dokumentem (sama kartka, bez przycisków) */
  target: RefObject<HTMLElement | null>
  /** Nazwa pliku bez .pdf, np. „Oferta OF-1-2026” */
  fileName: string
  size?: 'sm' | 'default'
  /** Który przycisk jest wyróżniony */
  primary?: 'pdf' | 'print'
}) {
  const [busy, setBusy] = useState(false)
  const name = safeFilePart(fileName) || 'Dokument'
  const download = async () => {
    if (!target.current) return
    setBusy(true)
    try {
      await downloadElementPdf(target.current, name)
    } catch {
      toast.error('Nie udało się przygotować PDF – użyj „Drukuj” i wybierz „Zapisz jako PDF”.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Button size={size} variant={primary === 'print' ? 'default' : 'outline'} onClick={() => printWithFileName(name)}>
        <Printer className="mr-1.5 h-4 w-4" /> Drukuj
      </Button>
      <Button size={size} variant={primary === 'pdf' ? 'default' : 'outline'} disabled={busy} onClick={download}>
        {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />} Pobierz
        PDF
      </Button>
    </>
  )
}
