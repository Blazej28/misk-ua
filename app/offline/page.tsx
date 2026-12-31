import type { Metadata } from 'next'
import { OfflineWorkspace } from '@/components/offline/offline-workspace'

export const metadata: Metadata = { title: 'Tryb offline – MiSK' }
/** Strona statyczna: service worker (public/sw.js) trzyma ją w pamięci urządzenia i pokazuje, gdy nie ma internetu. */
export const dynamic = 'force-static'

export default function OfflinePage() {
  return <OfflineWorkspace />
}
