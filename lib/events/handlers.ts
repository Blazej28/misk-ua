import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Kto reaguje na zdarzenia (przegląd architektury A1-01). Moduł, który zgłasza zdarzenie (emitEvent), tego pliku
 * nie importuje wprost – dzięki temu faktury nie zależą od prowizji biur, dostarczania w MiSK ani dokumentów.
 * Każdy krok ma nazwę: po błędzie cron ponawia tylko kroki, które jeszcze nie przeszły, więc krok musi dać się
 * bezpiecznie powtórzyć. Moduły kroków ładujemy dopiero przy uruchomieniu (bez cyklu importów).
 */
export type EventPayloads = {
  'invoice.issued': { invoiceId: string; issuedBy?: string | null }
  'file.delete': { paths: string[] }
  /** `whatsapp`: załączniki z WhatsAppa (ich ścieżka nie ma firmy), zebrane przed usunięciem rozmów z bazy */
  'company.files.delete': { companyId: string; whatsapp?: string[] }
  'user.files.delete': { userId: string; whatsapp?: string[] }
}
export type EventType = keyof EventPayloads

type Handlers = { [T in EventType]: Record<string, (p: EventPayloads[T]) => Promise<void>> }

export const EVENT_HANDLERS: Handlers = {
  'invoice.issued': {
    // Szkic ze zdjęcia faktury: dokument w „Moje dokumenty” przestaje czekać
    photo_document: async ({ invoiceId }) => {
      const { error } = await createServiceRoleClient()
        .from('documents')
        .update({ superseded_at: new Date().toISOString() })
        .eq('sales_invoice_id', invoiceId)
        .is('superseded_at', null)
      if (error) throw new Error(error.message)
    },
    // Prowizja MiSK od faktury biura dla obsługiwanego klienta (gdy program włączony i biuro objęte)
    office_commission: async ({ invoiceId, issuedBy }) => {
      if (issuedBy === 'office-commission') return
      const { processOfficeInvoice } = await import('@/lib/office-commission/server')
      const oc = await processOfficeInvoice(invoiceId)
      if (oc.error) throw new Error(oc.error)
    },
    // Nabywca też używa MiSK (ten sam NIP): faktura od razu w jego Zakupach + powiadomienie
    misk_delivery: async ({ invoiceId }) => {
      // Czekamy na wynik: krok zlecony „w tle” był zapisywany jako zrobiony także wtedy, gdy się nie udał
      const { deliverSalesInvoice } = await import('@/lib/invoicing/misk-delivery')
      await deliverSalesInvoice(invoiceId)
    },
  },
  // Plik z prywatnego magazynu do usunięcia (lib/storage/delete-queue.ts)
  'file.delete': {
    storage: async ({ paths }) => {
      const { deleteUnreferencedFiles } = await import('@/lib/storage/delete-queue')
      await deleteUnreferencedFiles(paths)
    },
  },
  // Wszystkie pliki trwale usuniętej firmy (app/api/nimda/deleted-companies)
  'company.files.delete': {
    storage: async ({ companyId, whatsapp }) => {
      const { purgeCompanyFiles } = await import('@/lib/storage/retention')
      await purgeCompanyFiles(companyId, whatsapp)
    },
  },
  // Prywatne pliki usuniętego konta: PIT-11, wyciągi, paragony (deleteUser w lib/supabase-data.ts)
  'user.files.delete': {
    storage: async ({ userId, whatsapp }) => {
      const { purgeUserFiles } = await import('@/lib/storage/retention')
      await purgeUserFiles(userId, whatsapp)
    },
  },
}
