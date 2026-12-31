'use client'

/**
 * „Pobierz z KSeF” bez połączenia z KSeF: zamiast czerwonego komunikatu od razu okno „Połącz z KSeF”
 * (Profil Zaufany / podpis, token KSeF albo certyfikat). Serwer (/api/ksef/inbox/sync) zwraca noConnection,
 * gdy nikt w firmie nie ma połączenia (pobieranie jest wspólne dla firmy). Po połączeniu pobieranie rusza samo.
 */
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { KsefConnectDialog } from '@/components/ksef/ksef-connect-panel'

/** Czy odpowiedź /api/ksef/inbox/sync oznacza brak połączenia firmy z KSeF */
export function isNoKsefConnection(json: { noConnection?: boolean } | null | undefined): boolean {
  return !!json?.noConnection
}

export function useKsefConnectPrompt() {
  const { activeCompany } = useApp()
  const [open, setOpen] = useState(false)
  const after = useRef<(() => void) | null>(null)

  /** Otwiera okno „Połącz z KSeF”; `onConnected` – co zrobić po udanym połączeniu (np. ponowić pobieranie) */
  const prompt = (onConnected?: () => void) => {
    after.current = onConnected ?? null
    if (!activeCompany?.nip) {
      toast.error('Uzupełnij NIP firmy, żeby połączyć ją z KSeF.')
      return
    }
    toast.info('Firma nie jest jeszcze połączona z KSeF. Połącz ją, a faktury pobiorą się same.')
    setOpen(true)
  }

  const dialog = activeCompany?.id ? (
    <KsefConnectDialog
      open={open}
      onOpenChange={setOpen}
      companyId={activeCompany.id}
      companyName={activeCompany.name}
      nip={activeCompany.nip ?? ''}
      onConnected={r => {
        if (!r.connected) return
        setOpen(false)
        toast.success('Firma połączona z KSeF. Pobieram faktury…')
        const next = after.current
        after.current = null
        next?.()
      }}
    />
  ) : null

  return { prompt, dialog }
}
