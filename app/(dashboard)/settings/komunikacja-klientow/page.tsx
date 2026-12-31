import { notFound } from 'next/navigation'
import { ClientCommSettings } from '@/components/client-comm/settings-view'
import { CLIENT_COMM_ENABLED } from '@/lib/client-comm/enabled'

/** Ustawienia → Komunikacja z klientami (numer firmy, szablony powiadomień, zatwierdzanie, historia i koszty). */
export default function ClientCommSettingsPage() {
  if (!CLIENT_COMM_ENABLED) notFound()
  return <ClientCommSettings />
}
