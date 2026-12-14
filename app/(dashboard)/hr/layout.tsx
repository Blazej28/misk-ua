'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'

const LABELS: Record<string, string> = {
  '/hr': 'Kadry',
  '/hr/employees': 'Pracownicy',
  '/hr/contracts': 'Umowy',
  '/hr/attendance': 'Listy obecności',
  '/hr/timesheets': 'Czas pracy',
  '/hr/listy-godzin': 'Табелі годин',
  '/hr/absences': 'Nieobecności',
  '/hr/urlopy': 'Urlopy',
  '/hr/payroll': 'Płace',
  '/hr/documents': 'Dokumenty kadrowe',
  '/hr/dokumentacja': 'Dokumentacja BHP i badania',
  '/hr/deadlines': 'Terminy',
  '/hr/legalizacja': 'Legalizacja pobytu',
  '/hr/delegacje': 'Відрядження',
  '/hr/delegowanie': 'Delegowanie za granicę (A1)',
  '/hr/zaswiadczenia': 'Zaświadczenia',
  '/hr/stanowiska': 'Stanowiska i jawność płac',
  '/hr/ppk-autozapis': 'Autozapis do PPK 2027',
  '/hr/te-same-osoby': 'Te same osoby: Kadry i faktury',
  '/hr/rozliczenie-wyplat': 'Звірка виплат',
}

/** Strony, które mają już własną strzałkę powrotu w nagłówku. */
const OWN_BACK = [/^\/hr\/employees\/.+/, /^\/hr\/attendance\/print/, /^\/hr\/payroll\/new/, /^\/hr\/listy-godzin/]

/** Na każdej podstronie Kadr strzałka do strony nadrzędnej (np. Płace → Kadry, Lista płac → Płace). */
export default function HrLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? '/hr'
  const parts = pathname.replace(/\/$/, '').split('/').filter(Boolean)
  const show = parts.length > 1 && !OWN_BACK.some(r => r.test(pathname))
  const parent = '/' + parts.slice(0, -1).join('/')
  return (
    <>
      {show && (
        <Link
          href={parent}
          className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground print:hidden"
        >
          <ArrowLeft className="h-4 w-4" /> {LABELS[parent] ?? 'Wróć'}
        </Link>
      )}
      {children}
    </>
  )
}
