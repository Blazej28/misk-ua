'use client'

import { KSEF_ENABLED } from '@/lib/country/ua/pl-only'

import { InvoicingContextBanner } from '@/components/office/invoicing-context-banner'
import { useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { LIST_FILTER_PARAMS } from '@/lib/list-scroll'
import { FolderTabsContext, FolderTabsRow, ListHero } from '@/components/invoicing/list-layout'
import { useApp } from '@/lib/context'
import { useModuleEnabled } from '@/lib/use-company-access'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { Archive, FileText, FolderKanban, ShoppingCart, type LucideIcon } from 'lucide-react'
import { InvoiceListView } from '@/components/ksef/invoice-list-view'
import { SalesInvoiceList } from '@/components/invoicing/sales-invoice-list'
import { ProjectsList } from '@/components/invoicing/projects-list'
import { ArchivedInvoiceList } from '@/components/invoicing/archived-invoice-list'
import { PhotoInvoicesCard } from '@/components/invoicing/photo-invoices-card'
import { PurchasesToDescribeCard } from '@/components/invoicing/purchase-describe'
import { PurchaseNoticesCard } from '@/components/purchases/purchase-notices'
import { OtherSubjectInvoicesCard } from '@/components/invoicing/other-subject-invoices'
import { MyApprovalsCard } from '@/components/approvals/my-approvals-card'
import { NumberingCheckCard } from '@/components/invoicing/numbering-check-card'
import { SavedViewsButton } from '@/components/saved-views/saved-views-button'
import { applyViewToSearch, type SavedListView } from '@/lib/saved-views/core'

/** Faktury firmy: sprzedaż (wystawione w aplikacji + pobrane z KSeF) i zakupy (z KSeF). */
export default function InvoicesPage() {
  return (
    <Suspense>
      <InvoicesTabs />
    </Suspense>
  )
}

function InvoicesTabs() {
  const { activeCompany } = useApp()
  const param = useSearchParams().get('tab')
  // Moduł „Projekty i zakresy” wyłączony w firmie: bez zakładki Projekty
  const projectsOn = useModuleEnabled(activeCompany?.id, 'projects')
  const known = (p: string | null) =>
    (p === 'projects' && projectsOn) || p === 'purchases' || p === 'archive' ? (p as string) : 'sales'
  const [tab, setTab] = useState(known(param))
  useEffect(() => {
    setTab(known(param))
  }, [param, projectsOn])
  // Płynne przełączanie: do czasu wczytania nowej listy strona trzyma dotychczasową wysokość,
  // żeby ekran nie skakał w górę i w dół (lista na chwilę pokazuje „Ładowanie…”).
  const boxRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const [lockH, setLockH] = useState<number | null>(null)
  useEffect(() => {
    if (lockH == null) return
    const done = () => setLockH(null)
    const t = setTimeout(done, 3000)
    const inner = innerRef.current
    const ro =
      inner && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => inner.offsetHeight >= lockH && done())
        : null
    if (inner && ro) ro.observe(inner)
    return () => {
      clearTimeout(t)
      ro?.disconnect()
    }
  }, [lockH])
  // Zakładka w adresie — „Wstecz” z podglądu faktury wraca do tej samej zakładki
  const changeTab = (v: string) => {
    if (v !== tab && boxRef.current) setLockH(boxRef.current.offsetHeight)
    setTab(v)
    const sp = new URLSearchParams(window.location.search)
    sp.set('tab', v)
    // Filtry list (miesiąc, strona, szukaj…) należą do zakładki – przy zmianie zakładki od zera
    if (v !== tab) for (const k of LIST_FILTER_PARAMS) sp.delete(k)
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?${sp.toString()}`)
  }
  const tabs: { value: string; label: string; short: string; icon: LucideIcon }[] = [
    { value: 'sales', label: 'Sprzedaż (wystawione)', short: 'Sprzedaż', icon: FileText },
    { value: 'purchases', label: 'Zakupy', short: 'Zakupy', icon: ShoppingCart },
    ...(projectsOn ? [{ value: 'projects', label: 'Projekty', short: 'Projekty', icon: FolderKanban }] : []),
    // Archiwum ukryte: faktury z poprzedniego programu są na liście Sprzedaż (znacznik „import”).
    // Zakładka pokazuje się tylko po kliknięciu takiej faktury (szczegóły z wpłatami i kaucjami).
    ...(tab === 'archive' ? [{ value: 'archive', label: 'Archiwum', short: 'Archiwum', icon: Archive }] : []),
  ]
  // Zapisane widoki (Sprzedaż, Zakupy): nowy adres z filtrami widoku, a listy wczytują się od nowa (key),
  // bo filtry czytają z adresu przy starcie.
  const [viewKey, setViewKey] = useState(0)
  const applyView = (v: SavedListView) => {
    const search = applyViewToSearch(window.location.search, v, LIST_FILTER_PARAMS)
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?${search}`)
    const next = known(new URLSearchParams(search).get('tab'))
    if (next !== tab && boxRef.current) setLockH(boxRef.current.offsetHeight)
    setTab(next)
    setViewKey(k => k + 1)
  }
  const viewsOn = tab === 'sales' || tab === 'purchases'
  const tabsRow = (
    <FolderTabsRow
      tabs={tabs}
      extra={
        activeCompany && viewsOn ? (
          <SavedViewsButton list="faktury" allowed={LIST_FILTER_PARAMS} onApply={applyView} />
        ) : undefined
      }
    />
  )
  const pick = (
    <ListHero>
      <p className="text-muted-foreground">Wybierz firmę.</p>
    </ListHero>
  )
  const folder = (afterHero?: ReactNode) => ({
    tabs: tabsRow,
    afterHero: afterHero ? <div className="space-y-4">{afterHero}</div> : null,
  })
  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-4 pt-1 pb-8 sm:px-6 lg:px-8">
        {/* Pasek trybu księgowej na każdej zakładce (pusty = bez odstępu), żeby zakładki stały zawsze na tej samej wysokości. */}
        <div className="mb-4 empty:hidden">
          <InvoicingContextBanner />
        </div>
        <div ref={boxRef} style={lockH ? { minHeight: lockH } : undefined}>
          <div ref={innerRef}>
            <Tabs value={tab} onValueChange={changeTab} className="gap-0">
              <TabsContent value="sales" className="mt-0">
                {activeCompany ? (
                  <FolderTabsContext.Provider
                    value={folder(
                      <>
                        <MyApprovalsCard key={`a-${activeCompany.id}`} companyId={activeCompany.id} kind="sale" />
                        <PhotoInvoicesCard key={`s-${activeCompany.id}`} companyId={activeCompany.id} kind="sales" />
                        <NumberingCheckCard key={`n-${activeCompany.id}`} companyId={activeCompany.id} />
                      </>,
                    )}
                  >
                    <SalesInvoiceList key={`sales-${viewKey}`} companyId={activeCompany.id} />
                  </FolderTabsContext.Provider>
                ) : (
                  <FolderTabsContext.Provider value={folder()}>{pick}</FolderTabsContext.Provider>
                )}
              </TabsContent>
              <TabsContent value="projects" className="mt-0">
                <FolderTabsContext.Provider value={folder()}>
                  <ListHero>
                    {activeCompany && projectsOn ? (
                      <ProjectsList companyId={activeCompany.id} />
                    ) : (
                      <p className="text-muted-foreground">Wybierz firmę.</p>
                    )}
                  </ListHero>
                </FolderTabsContext.Provider>
              </TabsContent>
              <TabsContent value="archive" className="mt-0">
                <FolderTabsContext.Provider value={folder()}>
                  <ListHero>
                    {activeCompany ? (
                      <ArchivedInvoiceList companyId={activeCompany.id} />
                    ) : (
                      <p className="text-muted-foreground">Wybierz firmę.</p>
                    )}
                  </ListHero>
                </FolderTabsContext.Provider>
              </TabsContent>
              <TabsContent value="purchases" className="mt-0">
                <FolderTabsContext.Provider
                  value={folder(
                    activeCompany && (
                      <>
                        <MyApprovalsCard key={`a-${activeCompany.id}`} companyId={activeCompany.id} kind="ksef" />
                        <PurchasesToDescribeCard key={`d-${activeCompany.id}`} companyId={activeCompany.id} />
                        <PurchaseNoticesCard key={`n-${activeCompany.id}`} companyId={activeCompany.id} />
                        {KSEF_ENABLED && (
                          <OtherSubjectInvoicesCard key={`o-${activeCompany.id}`} companyId={activeCompany.id} />
                        )}
                        <PhotoInvoicesCard key={`c-${activeCompany.id}`} companyId={activeCompany.id} kind="cost" />
                      </>
                    ),
                  )}
                >
                  <InvoiceListView
                    key={`purchases-${viewKey}`}
                    fixedSubjectType="Subject2"
                    title="Faktury zakupowe"
                    subtitle="Рахунки від постачальників"
                  />
                </FolderTabsContext.Provider>
              </TabsContent>
            </Tabs>
          </div>
        </div>
      </div>
    </div>
  )
}
