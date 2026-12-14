import { Suspense } from 'react'
import { PayrollReconScreen } from '@/components/hr/payroll-recon/payroll-recon-screen'

/** Kadry → Rozliczenie wypłat: należne z list płac i rachunków ↔ przelewy i wypłaty z kasy, nadpłaty do zwrotu. */
export default function PayrollReconPage() {
  return (
    <Suspense>
      <PayrollReconScreen />
    </Suspense>
  )
}
