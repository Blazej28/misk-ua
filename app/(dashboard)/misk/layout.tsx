'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/lib/auth'
import { useApp } from '@/lib/context'
import { PasskeysCard } from '@/components/auth/passkeys-card'
import { TwoFactorCard } from '@/components/auth/two-factor-card'
import { Button } from '@/components/ui/button'
import { platformRouteAction } from '@/lib/platform/misk-company'

/**
 * Firma „MiSK” – ekrany obsługi programu w jasnym panelu (klienci i biura, pakiety, koszty, stawki, opłaty biur).
 * Dostęp: superadmin albo osoba z „Osoby z dostępem” (misk_service_operators, z 2FA). Serwer sprawdza to
 * w każdym zapytaniu (requireServiceAccess); tu tylko czytelny komunikat zamiast pustych tabel.
 *
 * Ekrany pokazują się tylko przy wybranej firmie MiSK: po przełączeniu na inną firmę wychodzimy do jej panelu
 * (wcześniej nagłówek pokazywał nową firmę, a strona dalej dane programu MiSK).
 */
export default function MiskProgramLayout({ children }: { children: React.ReactNode }) {
  const { currentUser, isLoading } = useAuth()
  const { activeCompany, setActiveCompany, userCompanies, viewMode } = useApp()
  const router = useRouter()
  const prevCompanyId = useRef<string | null>(null)
  const action = platformRouteAction(prevCompanyId.current, activeCompany, userCompanies)

  useEffect(() => {
    if (action === 'leave') router.replace(viewMode === 'client' ? '/client' : '/')
    else if (action === 'switch') {
      const platform = userCompanies.find(c => c.is_platform)
      if (platform) setActiveCompany(platform)
    }
    if (activeCompany?.is_platform) prevCompanyId.current = activeCompany.id
  }, [action, activeCompany, userCompanies, setActiveCompany, router, viewMode])

  // Osoba z obsługi bez drugiego kroku logowania włącza go od razu tutaj (null = jeszcze sprawdzamy)
  const operator = !isLoading && currentUser?.role !== 'super_admin' && currentUser?.service_operator === true
  const [needs2fa, setNeeds2fa] = useState<boolean | null>(null)
  useEffect(() => {
    if (!operator) return
    fetch('/api/obsluga/operatorzy', { cache: 'no-store' })
      .then(async r => setNeeds2fa(r.status === 403 && (await r.json()).code === 'service_2fa'))
      .catch(() => setNeeds2fa(false))
  }, [operator])

  if (isLoading) return null
  const allowed = currentUser?.role === 'super_admin' || currentUser?.service_operator === true
  if (allowed && action === 'block')
    return (
      <div className="mx-auto max-w-md p-8 text-center">
        <h1 className="mb-2 text-xl font-semibold">Wybierz firmę MiSK</h1>
        <p className="mb-4 text-sm text-muted-foreground">
          Ekrany obsługi programu działają tylko w firmie „MiSK”. Wybierz ją w przełączniku firm u góry.
        </p>
        <Link href="/" className="text-sm underline">
          Wróć do panelu
        </Link>
      </div>
    )
  if (!allowed)
    return (
      <div className="mx-auto max-w-md p-8 text-center">
        <h1 className="mb-2 text-xl font-semibold">Brak dostępu</h1>
        <p className="mb-4 text-sm text-muted-foreground">
          Ten ekran widzą tylko osoby z obsługi programu MiSK. Dostęp nadaje superadmin.
        </p>
        <Link href="/" className="text-sm underline">
          Wróć do panelu
        </Link>
      </div>
    )
  if (operator && needs2fa)
    return (
      <div className="mx-auto max-w-md space-y-4 p-4 sm:p-8" data-testid="obsluga-2fa">
        <h1 className="text-center text-xl font-semibold">Włącz weryfikację dwuetapową</h1>
        <p className="text-center text-sm text-muted-foreground">
          Panel obsługi programu działa tylko na koncie z weryfikacją dwuetapową (2FA). Włącz ją poniżej albo dodaj
          klucz dostępu (odcisk palca, Windows Hello), zapisz kody zapasowe i przejdź do panelu.
        </p>
        <TwoFactorCard />
        <PasskeysCard />
        <Button onClick={() => window.location.reload()} className="w-full">
          Przejdź do panelu
        </Button>
      </div>
    )
  if (operator && needs2fa === null) return null
  // Przełączanie firmy w toku: nie pokazujemy danych programu pod nazwą innej firmy
  if (action !== 'ok') return null
  return <>{children}</>
}
