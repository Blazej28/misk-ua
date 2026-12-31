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
import { MenuTabsSettings } from '@/components/modules/menu-tabs-settings'
import { MyMenuModules } from '@/components/modules/my-menu-modules'
import { AskForModules, canAskForModule, ModuleRequestsInbox } from '@/components/modules/module-requests'
import { BrandColorSettings } from '@/components/brand/brand-color-settings'
import { CzuwanieSetting } from '@/components/czuwanie/czuwanie-setting'
import { WarehouseCategoriesSettings } from '@/components/warehouse/warehouse-categories-settings'
import { InfoTip } from '@/components/personal/info-tip'
import { FormScopeCard } from '@/components/company/form-scope-card'
import { TaxFormYearsCard } from '@/components/company/tax-form-years-card'
import { isCompanyAccountantRole } from '@/lib/auth/accountant-hidden'

/** Nagłówek części ekranu: od razu widać, czy zmiana dotyczy tylko mnie, czy całej firmy. */
function GroupTitle({ title, text }: { title: string; text: string }) {
  return (
    <div className="border-b pb-2 pt-2">
      <h2 className="text-xl font-bold tracking-tight">{title}</h2>
      <p className="text-sm text-muted-foreground">{text}</p>
    </div>
  )
}

/**
 * Ustawienia programu w dwóch częściach: „Mój program” (każda osoba, zmiany tylko u niej) i „Cała firma”
 * (Właściciel, Administrator, superadmin): moduły dodatkowe, kolor firmy, kategorie kosztów i zakresy.
 */
export default function ProgramSettingsPage() {
  const { activeCompany } = useApp()
  const access = useCompanyAccess(activeCompany?.id)
  const isAdmin = !!access && (access.isSuperAdmin || isTeamAdminRole(access.role))
  // Księgowa firmy widzi tylko sekcję działów wg formy firmy (może włączyć dział w menu)
  const isCompanyAccountant = !!access && !isAdmin && isCompanyAccountantRole(access.role)

  const ready = !!access
  // Link z kotwicą (#kategorie) z listy zakupów i faktury
  useEffect(() => {
    if (!ready || !window.location.hash) return
    const el = document.getElementById(window.location.hash.slice(1))
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [ready])

  // „Mój program”: zmiany tylko dla tej osoby, każda rola. Superadmin spoza firmy nie ma w niej swojego menu.
  const mySections =
    activeCompany && access ? (
      <>
        <GroupTitle title="Mój program" text="Zmieniasz tylko u siebie. Inne osoby w firmie niczego nie zauważą." />
        <section id="moj-kolor" className="scroll-mt-20 space-y-3">
          <div>
            <h2 className="text-lg font-semibold">Mój kolor</h2>
            <p className="text-sm text-muted-foreground">
              Kolor menu, przycisków i akcentów, który widzisz tylko Ty, we wszystkich swoich firmach. Jasny albo ciemny
              wygląd wybierzesz w menu konta → „Motyw”.
            </p>
          </div>
          <BrandColorSettings companyId={activeCompany.id} scope="moje" />
        </section>
        {!access.isSuperAdmin && !access.ownOnly && (
          <>
            <section id="moje-menu" className="scroll-mt-20 space-y-3">
              <div>
                <h2 className="text-lg font-semibold">Moduły w moim menu</h2>
                <p className="text-sm text-muted-foreground">
                  Schowaj ze swojego menu to, czego nie używasz. Zmiana dotyczy tylko Ciebie, moduł działa dalej dla
                  firmy i zostaje dostępny w „Więcej” oraz pod linkiem.
                </p>
              </div>
              <MyMenuModules companyId={activeCompany.id} access={access} />
            </section>
            <section id="moje-zakladki" className="scroll-mt-20 space-y-3">
              <div>
                <h2 className="text-lg font-semibold">Zakładki w moim menu</h2>
                <p className="text-sm text-muted-foreground">
                  Schowaj pojedynczą zakładkę, a reszta modułu zostanie, np. „Delegowanie za granicę (A1)” bez całych
                  Kadr. Zmiana dotyczy tylko Ciebie, a dane zostają.
                </p>
              </div>
              <MenuTabsSettings key={activeCompany.id} companyId={activeCompany.id} access={access} scope="moje" />
            </section>
            <CzuwanieSetting companyId={activeCompany.id} />
          </>
        )}
        {canAskForModule(access) && (
          <section id="popros" className="scroll-mt-20 space-y-3">
            <div>
              <h2 className="text-lg font-semibold">Poproś szefa o moduł</h2>
              <p className="text-sm text-muted-foreground">
                Tych modułów Twoja firma jeszcze nie używa. Przeczytaj opis, zobacz samouczek i wyślij prośbę. Włącza i
                płaci właściciel firmy.
              </p>
            </div>
            <AskForModules companyId={activeCompany.id} access={access} />
          </section>
        )}
      </>
    ) : null

  return (
    <div className="flex-1 space-y-6 p-4 sm:p-6">
      <div>
        <Link
          href="/settings"
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Ustawienia
        </Link>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
          <SlidersHorizontal className="h-6 w-6 text-primary" /> Ustawienia programu
          <InfoTip icon="help" label="Co tu widać?">
            „Mój program” to Twój wygląd i menu. Ustawienia całej firmy zmienia jej administrator, inne firmy mają
            własne.
          </InfoTip>
        </h1>
      </div>

      {!activeCompany ? (
        <p className="text-sm text-muted-foreground">Wybierz firmę.</p>
      ) : !access ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
        </p>
      ) : isCompanyAccountant ? (
        <>
          {mySections}
          <section id="forma-firmy" className="scroll-mt-20 space-y-3">
            <div>
              <h2 className="text-lg font-semibold">Forma opodatkowania i księgowość wg formy firmy</h2>
              <p className="text-sm text-muted-foreground">
                Spółka z CIT i pełną księgowością potrzebuje czego innego niż JDG na liniowym czy ryczałcie. Menu
                pokazuje tylko działy, które dotyczą tej firmy.
              </p>
            </div>
            <TaxFormYearsCard company={activeCompany} />
            <FormScopeCard company={activeCompany} />
          </section>
        </>
      ) : !isAdmin ? (
        <>
          {mySections}
          <Card>
            <CardContent className="flex items-start gap-3 p-6">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400" />
              <div>
                <p className="font-medium">Ustawienia całej firmy</p>
                <p className="text-sm text-muted-foreground">
                  Zmienia je Właściciel albo Administrator firmy. Poproś go o zmianę lub o nadanie roli w Dostępach
                  firmy.
                </p>
              </div>
            </CardContent>
          </Card>
        </>
      ) : (
        <>
          <ModuleRequestsInbox companyId={activeCompany.id} />
          {mySections}
          <GroupTitle title="Cała firma" text="Te ustawienia działają u wszystkich osób w firmie." />
          <section id="moduly" className="scroll-mt-20 space-y-3">
            <div>
              <h2 className="text-lg font-semibold">Moduły programu</h2>
              <p className="text-sm text-muted-foreground">
                Wyłącz to, czego firma nie używa: moduł zniknie z menu i formularzy. Dane nie są usuwane, wracają po
                ponownym włączeniu. Faktury, zakupy, KSeF, dokumenty, bank i podatki są zawsze włączone.
              </p>
            </div>
            <ModulesSettings companyId={activeCompany.id} access={access} />
          </section>
          <section id="zakladki" className="scroll-mt-20 space-y-3">
            <div>
              <h2 className="text-lg font-semibold">Zakładki w menu firmy</h2>
              <p className="text-sm text-muted-foreground">
                Schowaj pojedynczą zakładkę wszystkim osobom w firmie oprócz księgowej. Moduł działa dalej, dane
                zostają, a zakładkę przywrócisz jednym kliknięciem.
              </p>
            </div>
            <MenuTabsSettings key={activeCompany.id} companyId={activeCompany.id} access={access} scope="firma" />
          </section>
          <section id="forma-firmy" className="scroll-mt-20 space-y-3">
            <div>
              <h2 className="text-lg font-semibold">Облік за формою фірми</h2>
              <p className="text-sm text-muted-foreground">
                ТОВ на загальній системі з повним бухобліком і ФОП на єдиному податку потребують різного. Меню показує
                лише розділи, що стосуються цієї фірми.
              </p>
            </div>
            <TaxFormYearsCard company={activeCompany} />
            <FormScopeCard company={activeCompany} />
          </section>
          <section id="kolorystyka" className="scroll-mt-20 space-y-3">
            <div>
              <h2 className="text-lg font-semibold">Kolor firmy</h2>
              <p className="text-sm text-muted-foreground">
                Widzą go osoby, które nie wybrały własnego koloru w „Mój kolor”.
              </p>
            </div>
            <BrandColorSettings companyId={activeCompany.id} scope="firma" />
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
                  Grupy, w których Magazyn pokazuje towary. Dodawaj, zmieniaj nazwy i kolejność. Usunięcie kategorii nie
                  usuwa pozycji, tylko przenosi je do innej.
                </p>
              </div>
              <WarehouseCategoriesSettings companyId={activeCompany.id} />
            </section>
          )}
          <section id="sklepy" className="scroll-mt-20 space-y-3">
            <div>
              <h2 className="text-lg font-semibold">Sklepy</h2>
              <p className="text-sm text-muted-foreground">
                Skąd był zakup. Gdy lista jest pusta, wybór sklepu nie pojawia się na fakturach.
              </p>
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
