'use client'

import dynamic from 'next/dynamic'
import { useApp } from '@/lib/context'

// Pasek demo z danymi firm demo (~120 KB) ładuje się tylko w firmie demo, a nie na każdej stronie u każdego.
const DemoBanner = dynamic(() => import('@/components/demo/demo-banner').then(m => ({ default: m.DemoBanner })), {
  ssr: false,
})

/** Pokazuje pasek demo tylko w firmie demo (DemoBanner i tak nic nie robi poza nią). */
export function DemoBannerGate() {
  const { activeCompany } = useApp()
  if (!activeCompany?.is_demo) return null
  return <DemoBanner />
}
