import { redirect } from 'next/navigation'

// Dawny ekran demonstracyjny. Prawdziwe deklaracje: PIT-11, PIT-4R, PIT-8AR w /hr/deklaracje,
// DRA, RCA, RSA (plik KEDU) w ZUS klientów (/companies/zus).
export default function DeclarationsPage() {
  redirect('/hr/deklaracje')
}
