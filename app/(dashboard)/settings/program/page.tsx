'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, ShieldAlert, SlidersHorizontal } from 'lucide-react'
import { useApp } from '@/lib/context'
import { moduleOn, useCompanyAccess } from '@/lib/use-company-access'
import { isTeamAdminRole } from '@/lib/team'
import { Card, CardContent } from '@/components/ui/card'
import { CategoriesSettingsTab } from '@/components/invoicing/categories-settings-tab'
import { ModulesSettings } from '@/components/modules/modules-settings'
import { BrandColorSettings } from '@/components/brand/brand-color-settings'
import { WarehouseCategoriesSettings } from '@/components/warehouse/warehouse-categories-settings'
import { InfoTip } from '@/components/personal/info-tip'
import { FormScopeCard } from '@/components/company/form-scope-card'
import { isCompanyAccountantRole } from '@/lib/auth/accountant-hidden'

/**
 * Ustawienia programu: ustawienia firmy zmieniane lokalnie przez jej administratora
 * (Właściciel, Administrator, superadmin). Moduły dodatkowe, kategorie kosztów i zakresy.
 */
export default function ProgramSettingsPage() {
  const { activeCompany } = useApp()
  const access = useCompanyAccess(activeCompany?.id)
  const isAdmin = !!access && (access.isSuperAdmin || isTeamAdminRole(access.role))
  // Księgowa firmy widzi tylko sekcję działów wg formy firmy (może włączyć dział w menu)
  const isCompanyAccountant = !!access && !isAdmin && isCompanyAccountantRole(access.role)

  // Link z kotwicą (#kategorie) z listy zakupów i faktury
  useEffect(() => {
    if (!(isAdmin || isCompanyAccountant) || !window.location.hash) return
    const el = document.getElementById(window.location.hash.slice(1))
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [isAdmin, isCompanyAccountant])

  return (
    <div className="flex-1 space-y-6 p-4 sm:p-6">
      <div>
        <Link href="/settings" className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Ustawienia
        </Link>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
          <SlidersHorizontal className="h-6 w-6 text-primary" /> Ustawienia programu
         <InfoTip icon="help" label="Co tu widać?">Ustawienia tylko dla tej firmy. Zmienia je administrator firmy, inne firmy mają własne.</InfoTip></h1>
      </div>

      {!activeCompany ? (
        <p className="text-sm text-muted-foreground">Wybierz firmę.</p>
      ) : !access ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
        </p>
      ) : isCompanyAccountant ? (
        <section id="forma-firmy" className="scroll-mt-20 space-y-3">
          <div>
            <h2 className="text-lg font-semibold">Облік за формою фірми</h2>
            <p className="text-sm text-muted-foreground">
              ТОВ на загальній системі з повним бухобліком і ФОП на єдиному податку потребують різного. Меню показує лише розділи, що стосуються цієї фірми.
            </p>
          </div>
          <FormScopeCard company={activeCompany} />
        </section>
      ) : !isAdmin ? (
        <Card>
          <CardContent className="flex items-start gap-3 p-6">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-medium">Tylko dla administratora firmy</p>
              <p className="text-sm text-muted-foreground">
                Ustawienia programu zmienia Właściciel albo Administrator firmy. Poproś go o zmianę lub o nadanie roli w Dostępach firmy.
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          <section id="moduly" className="scroll-mt-20 space-y-3">
            <div>
              <h2 className="text-lg font-semibold">Moduły programu</h2>
              <p className="text-sm text-muted-foreground">
                Wyłącz to, czego firma nie używa: moduł zniknie z menu i formularzy. Dane nie są usuwane, wracają po ponownym włączeniu.
                Faktury, zakupy, KSeF, dokumenty, bank i podatki są zawsze włączone.
              </p>
            </div>
            <ModulesSettings companyId={activeCompany.id} access={access} />
          </section>
          <section id="forma-firmy" className="scroll-mt-20 space-y-3">
            <div>
              <h2 className="text-lg font-semibold">Облік за формою фірми</h2>
              <p className="text-sm text-muted-foreground">
                ТОВ на загальній системі з повним бухобліком і ФОП на єдиному податку потребують різного. Меню показує лише розділи, що стосуються цієї фірми.
              </p>
            </div>
            <FormScopeCard company={activeCompany} />
          </section>
          <section id="kolorystyka" className="scroll-mt-20 space-y-3">
            <div>
              <h2 className="text-lg font-semibold">Kolorystyka</h2>
              <p className="text-sm text-muted-foreground">Kolor przycisków i akcentów w programie tej firmy. Możesz w każdej chwili wrócić do standardowych kolorów.</p>
            </div>
            <BrandColorSettings companyId={activeCompany.id} />
          </section>
          <section id="kategorie" className="scroll-mt-20 space-y-3">
            <h2 className="text-lg font-semibold">Kategorie kosztów</h2>
            <CategoriesSettingsTab companyId={activeCompany.id} />
          </section>
          {moduleOn(access, 'warehouse') && (
            <section id="kategorie-magazynu" className="scroll-mt-20 space-y-3">
              <div>
                <h2 className="text-lg font-semibold">Kategorie magazynu</h2>
                <p className="text-sm text-muted-foreground">
                  Grupy, w których Magazyn pokazuje towary. Dodawaj, zmieniaj nazwy i kolejność. Usunięcie kategorii nie usuwa pozycji, tylko przenosi je do innej.
                </p>
              </div>
              <WarehouseCategoriesSettings companyId={activeCompany.id} />
            </section>
          )}
          <section id="sklepy" className="scroll-mt-20 space-y-3">
            <div>
              <h2 className="text-lg font-semibold">Sklepy</h2>
              <p className="text-sm text-muted-foreground">Skąd był zakup. Gdy lista jest pusta, wybór sklepu nie pojawia się na fakturach.</p>
            </div>
            <CategoriesSettingsTab companyId={activeCompany.id} kind="stores" />
          </section>
        </>
      )}
      {activeCompany && isAdmin && moduleOn(access, 'projects') && (
        <section id="zakresy" className="scroll-mt-20 space-y-3">
          <h2 className="text-lg font-semibold">Zakresy</h2>
          <CategoriesSettingsTab companyId={activeCompany.id} kind="scopes" />
        </section>
      )}
    </div>
  )
}
