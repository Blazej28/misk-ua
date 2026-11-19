// /app/(dashboard)/finance/layout.tsx
// Layout for Finance Dashboard

import { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Finanse i Rentowność | NIMDA 2.0',
  description: 'Zarządzaj finansami, przychódami, kosztami i rentowością klientów',
}

export default function FinanceLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return <>{children}</>
}
