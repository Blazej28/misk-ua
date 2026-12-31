'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Loader2 } from 'lucide-react'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { OnboardingWizard } from '@/components/onboarding/onboarding-wizard'
import { refreshOnboardingStatus } from '@/components/onboarding/onboarding-gate'
import { BusinessProfileCard, type ProfileRow } from '@/components/onboarding/business-profile'

/**
 * Profil działalności firmy (wynik onboardingu): opis, analiza MiSKi, wybrane moduły.
 * Właściciel/Administrator może przejść onboarding ponownie; księgowa i inni widzą sam profil.
 */
export default function OnboardingPage() {
  const { activeCompany } = useApp()
  const [data, setData] = useState<{ row: ProfileRow | null; canComplete: boolean } | null>(null)
  const [edit, setEdit] = useState(false)

  useEffect(() => {
    if (!activeCompany) return
    setData(null)
    setEdit(false)
    fetch(`/api/onboarding?companyId=${encodeURIComponent(activeCompany.id)}`, { cache: 'no-store' })
      .then(r => r.json())
      .then(d => {
        setData({ row: d.row ?? null, canComplete: !!d.canComplete })
        if (d.canComplete && d.row?.status !== 'completed') setEdit(true)
      })
      .catch(() => setData({ row: null, canComplete: false }))
  }, [activeCompany])

  if (!activeCompany || !data) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold">Профіль діяльності</h1>
          <p className="text-sm text-muted-foreground">
            Як працює фірма {activeCompany.name} і які модулі підібрала MiSKA.
          </p>
        </div>
        {data.canComplete && !edit && (
          <Button variant="outline" onClick={() => setEdit(true)}>
            Розповісти про фірму ще раз
          </Button>
        )}
      </div>

      {edit ? (
        <OnboardingWizard
          companyId={activeCompany.id}
          embedded
          onDone={() => {
            refreshOnboardingStatus(activeCompany.id)
            window.location.reload()
          }}
        />
      ) : data.row?.analysis ? (
        <BusinessProfileCard row={data.row} />
      ) : (
        <p className="text-sm text-muted-foreground">Фірма ще не описала свою діяльність.</p>
      )}

      {!edit && (
        <p className="text-xs text-muted-foreground">
          Модулі можна змінити в{' '}
          <Link href="/settings/program" className="underline">
            Налаштуваннях програми
          </Link>{' '}
          → Модулі програми.
        </p>
      )}
    </div>
  )
}
