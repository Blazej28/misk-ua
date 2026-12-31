'use client'

import { MissionControl } from '@/components/nimda/mission-control'

/**
 * Centrum dowodzenia w firmie MiSK (Administrator MiSK): stan programu i pieniędzy MiSK – należności, koszty,
 * firmy, onboarding, zadania automatyczne – bez wglądu w dane firm i bez narzędzi superadmina.
 */
export default function MiskCommandCenterPage() {
  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6">
      <MissionControl variant="light" widok="misk" />
    </div>
  )
}
