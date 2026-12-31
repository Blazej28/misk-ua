'use client'

import { KSEF_ENABLED } from '@/lib/country/ua/pl-only'

import { use } from 'react'
import Link from 'next/link'
import { ArrowLeft, Building2, Calendar, CheckCircle2, FileText, FolderOpen, Settings } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { OwnerInviteCard } from '@/components/przeniesienie/owner-invite-card'
import { InvoicingModeCard } from '@/components/company/invoicing-mode-card'
import { ClientLimitsCard } from '@/components/office/limits-card'
import { LIMITS_CARD_ENABLED } from '@/lib/office/limits-flag'
import { useApp } from '@/lib/context'

const TAX_FORM: Record<string, string> = {
  ryczalt: 'ryczałt',
  skala: 'skala podatkowa',
  kpir: 'skala podatkowa (KPiR)',
  liniowy: 'podatek liniowy',
  karta_podatkowa: 'karta podatkowa',
  cit_19: 'CIT 19%',
  cit_9: 'CIT 9%',
  estonski_cit: 'CIT estoński',
  not_set: 'nie ustawiono',
  other: 'inna',
}

/** Karta firmy: dane z rejestru, tryb wystawiania faktur (KSeF) i skróty do pracy na tej firmie. */
export default function CompanyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const { userCompanies, activeCompany, setActiveCompany } = useApp()
  const company = userCompanies.find(c => c.id === id)

  if (!company) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4">
        <Building2 className="h-12 w-12 text-muted-foreground" />
        <h1 className="text-2xl font-semibold">Firma nie znaleziona</h1>
        <p className="text-muted-foreground">Nie masz dostępu do tej firmy albo jeszcze się wczytuje.</p>
        <Button asChild>
          <Link href="/companies">Wróć do listy firm</Link>
        </Button>
      </div>
    )
  }
  const active = activeCompany?.id === company.id
  const address = [company.street, [company.postal_code, company.city].filter(Boolean).join(' ')]
    .filter(Boolean)
    .join(', ')
  const go = (href: string) => (active ? href : `${href}${href.includes('?') ? '&' : '?'}company=${company.id}`)

  return (
    <div className="space-y-6 p-4 md:p-6">
      <Button variant="ghost" className="-ml-2 w-fit" asChild>
        <Link href="/companies">
          <ArrowLeft className="mr-2 h-4 w-4" /> Wróć do listy firm
        </Link>
      </Button>
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
        <div className="flex items-start gap-4">
          <div className="rounded-lg bg-primary/10 p-3">
            <Building2 className="h-8 w-8 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{company.name}</h1>
            <p className="text-muted-foreground">
              NIP: {company.nip || '—'}
              {company.regon ? ` · REGON ${company.regon}` : ''}
              {company.krs ? ` · KRS ${company.krs}` : ''}
            </p>
            <div className="mt-1 flex flex-wrap gap-2">
              {company.tax_form && <Badge variant="outline">{TAX_FORM[company.tax_form] ?? company.tax_form}</Badge>}
              {company.vat_payer !== undefined && (
                <Badge variant="outline">{company.vat_payer ? 'czynny VAT' : 'zwolniony z VAT'}</Badge>
              )}
              {active && (
                <Badge>
                  <CheckCircle2 className="mr-1 h-3 w-3" /> wybrana firma
                </Badge>
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!active && <Button onClick={() => setActiveCompany(company)}>Pracuj na tej firmie</Button>}
          <Button variant="outline" asChild>
            <Link href="/settings">
              <Settings className="mr-2 h-4 w-4" /> Dane firmy
            </Link>
          </Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Dane firmy</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">Adres</span>
              <span className="text-right">{address || '—'}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">Forma opodatkowania</span>
              <span>{company.tax_form ? (TAX_FORM[company.tax_form] ?? company.tax_form) : '—'}</span>
            </div>
            <p className="pt-2 text-xs text-muted-foreground">Dane zmienisz w Ustawieniach (przy wybranej firmie).</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Szybkie akcje</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <Button variant="outline" className="w-full justify-start" asChild>
              <Link href={go('/invoices')}>
                <FileText className="mr-2 h-4 w-4" /> Faktury
              </Link>
            </Button>
            <Button variant="outline" className="w-full justify-start" asChild>
              <Link href={go('/client/documents')}>
                <FolderOpen className="mr-2 h-4 w-4" /> Dokumenty firmy
              </Link>
            </Button>
            <Button variant="outline" className="w-full justify-start" asChild>
              <Link href={go('/rozliczenie')}>
                <Calendar className="mr-2 h-4 w-4" /> Rozliczenie miesiąca
              </Link>
            </Button>
          </CardContent>
        </Card>
        <div id="wlasciciel" className="scroll-mt-20 empty:hidden lg:col-span-2">
          <OwnerInviteCard key={`owner-${company.id}`} companyId={company.id} onlyWithoutOwner />
        </div>
        {KSEF_ENABLED && (
          <div id="ksef" className="scroll-mt-20 lg:col-span-2">
            <InvoicingModeCard companyId={company.id} />
          </div>
        )}
      </div>
    </div>
  )
}
