import { Camera, Mail, Receipt, Sparkles, Upload, type LucideIcon } from 'lucide-react'

export type AddAction = { title: string; hint: string; icon: LucideIcon; href: string }

/** Zdarzenie otwierające okno dodawania na stronie Moje dokumenty (Next nie przeładuje tej samej strony). */
export const DOCUMENTS_UPLOAD_EVENT = 'documents:upload'

/**
 * Szybkie dodawanie: „+” w dolnym pasku na telefonie i „+ Nowy” w górnym pasku na komputerze (od 17.12.2026).
 * has(href): czy osoba ma tę pozycję w menu (te same uprawnienia i moduły co menu).
 */
export function buildAddActions(has: (href: string) => boolean, miskaHref: string | null): AddAction[] {
  return [
    ...(has('/client/documents')
      ? [
          {
            title: 'Zdjęcie lub plik dokumentu',
            hint: 'Faktura kosztowa, paragon, umowa. MiSKa odczyta dane',
            icon: Camera,
            href: '/client/documents?upload=1',
          },
        ]
      : []),
    ...(has('/invoices')
      ? [{ title: 'Wystaw fakturę', hint: 'Sprzedaż, proforma, korekta', icon: Receipt, href: '/invoices/new' }]
      : []),
    ...(has('/invoices')
      ? [{ title: 'Faktura kosztowa ręcznie', hint: 'Wpisz zakup bez skanu', icon: Upload, href: '/invoices/cost' }]
      : []),
    ...(miskaHref
      ? [{ title: 'Zapytaj MiSKę', hint: 'Np. „Ile faktur jest po terminie?”', icon: Sparkles, href: miskaHref }]
      : []),
    { title: 'Nowa wiadomość', hint: 'Do księgowej lub zespołu, z plikami', icon: Mail, href: '/messages' },
  ]
}
