'use client'

import { useState } from 'react'
import { 
  FileText, 
  Upload,
  MessageSquare,
  CheckCircle2,
  Clock,
  AlertTriangle,
  CreditCard,
  ArrowRight,
  Plus,
  Bot,
  Calendar,
  FileCheck,
  Building2,
  BanknoteIcon,
  ListChecks,
  Copy,
  Check,
  Shield,
  ChevronRight,
  FolderOpen,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { useApp } from '@/lib/context'
import { 
  mockMonthlyPeriods, 
  mockMissingDocuments,
  mockInvoices,
  mockDocuments,
  monthStatusLabels,
  monthStatusColors,
  getCompanyInvoices,
  getCompanyDocuments,
  getCompanyMissingDocuments,
} from '@/lib/mock-data'
import Link from 'next/link'
import { toast } from 'sonner'

export default function ClientDashboard() {
  const { activeCompany, viewMode, setViewMode } = useApp()
  const [openPaymentModal, setOpenPaymentModal] = useState<string | null>(null)
  const [copiedField, setCopiedField] = useState<string | null>(null)
  
  // If accountant view, show redirect
  if (viewMode === 'accountant') {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <h1 className="text-2xl font-semibold">Panel księgowej</h1>
        <p className="text-muted-foreground">Przełącz widok na klienta, aby zobaczyć panel klienta</p>
        <Button onClick={() => setViewMode('client')}>
          Przełącz na widok klienta
        </Button>
      </div>
    )
  }
  
  if (!activeCompany) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <h1 className="text-2xl font-semibold">Brak aktywnej firmy</h1>
        <p className="text-muted-foreground">Wybierz firmę z górnego paska</p>
      </div>
    )
  }
  
  const currentMonth = '2026-05'
  const period = mockMonthlyPeriods.find(p => p.company_id === activeCompany.id && p.month === currentMonth)
  const missingDocs = getCompanyMissingDocuments(activeCompany.id, currentMonth)
  const invoices = getCompanyInvoices(activeCompany.id)
  const documents = getCompanyDocuments(activeCompany.id, currentMonth)
  
  // Calculate progress
  const totalExpectedDocs = (period?.received_documents || 0) + (period?.missing_documents || 0)
  const progress = totalExpectedDocs > 0 
    ? Math.round(((period?.received_documents || 0) / totalExpectedDocs) * 100)
    : 0
  
  return (
    <div className="space-y-6">
      {/* Hero: firma + status miesiąca */}
      <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-[linear-gradient(135deg,oklch(0.27_0.09_262)_0%,oklch(0.21_0.07_262)_55%,oklch(0.24_0.07_215)_100%)] p-6 text-white shadow-lift sm:p-8">
        <div className="pointer-events-none absolute -top-24 -left-20 h-72 w-72 rounded-full bg-[oklch(0.70_0.14_166/0.28)] blur-3xl" />
        <div className="pointer-events-none absolute -right-16 -bottom-28 h-80 w-80 rounded-full bg-[oklch(0.82_0.11_85/0.16)] blur-3xl" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(oklch(1_0_0/0.06)_1px,transparent_1px)] [background-size:18px_18px] [mask-image:linear-gradient(180deg,black,transparent_70%)]" />

        <div className="relative flex flex-col gap-8 lg:flex-row lg:items-stretch">
          <div className="flex-1">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/15 backdrop-blur">
                <Building2 className="h-5 w-5 text-[oklch(0.85_0.12_166)]" />
              </span>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/55">Panel klienta</p>
                <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
                  {activeCompany.name}
                </h1>
              </div>
            </div>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-2 text-sm font-medium text-white/80">
                <Calendar className="h-4 w-4 text-[oklch(0.85_0.12_166)]" />
                Status miesiąca: Maj 2026
              </span>
              {period ? (
                <Badge
                  variant="outline"
                  className={`${monthStatusColors[period.status]} border-0 px-3 py-1 text-xs font-semibold shadow-sm`}
                >
                  {monthStatusLabels[period.status]}
                </Badge>
              ) : (
                <Badge variant="outline" className="border-white/20 text-white/80">Brak danych</Badge>
              )}
            </div>

            <div className="mt-5 max-w-2xl">
              <div className="mb-2 flex items-end justify-between">
                <span className="text-sm text-white/65">Kompletność dokumentów</span>
                <span className="text-3xl font-bold tracking-tight tabular-nums">
                  {progress}<span className="text-lg text-white/60">%</span>
                </span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-white/10 ring-1 ring-white/10">
                <div
                  className="h-full rounded-full bg-[linear-gradient(90deg,oklch(0.70_0.14_166),oklch(0.84_0.13_150))] shadow-[0_0_16px_oklch(0.75_0.14_166/0.6)] transition-[width] duration-700"
                  style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
                />
              </div>
              <p className="mt-2 text-xs text-white/55">
                {period?.received_documents || 0} z {totalExpectedDocs} dokumentów
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.06] p-5 backdrop-blur-md lg:w-[380px]">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/55">Co trzeba zrobić</p>
            {missingDocs.length > 0 ? (
              <ul className="space-y-2.5">
                {missingDocs.slice(0, 3).map((doc) => (
                  <li key={doc.id} className="flex items-start gap-2.5 text-sm text-white/90">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[oklch(0.80_0.15_70/0.18)]">
                      <AlertTriangle className="h-3 w-3 text-[oklch(0.85_0.15_75)]" />
                    </span>
                    <span>{doc.description}</span>
                  </li>
                ))}
                {missingDocs.length > 3 && (
                  <li className="text-sm text-white/55">
                    +{missingDocs.length - 3} więcej...
                  </li>
                )}
              </ul>
            ) : (
              <div className="flex items-center gap-2 text-sm text-[oklch(0.85_0.12_166)]">
                <CheckCircle2 className="h-4 w-4" />
                <span>Wszystkie dokumenty kompletne!</span>
              </div>
            )}
            <Link
              href="/client/documents?upload=1"
              className="mt-auto inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-[oklch(0.25_0.08_262)] shadow-[0_8px_20px_-8px_oklch(0_0_0/0.5)] transition-all hover:-translate-y-px hover:bg-white/95"
            >
              <Upload className="h-4 w-4" />
              Dodaj dokument
            </Link>
          </div>
        </div>
      </section>

      {/* Szybkie akcje */}
      <div className="grid gap-4 md:grid-cols-3">
        {[
          { href: '/client/documents', icon: FolderOpen, title: 'Moje dokumenty', desc: 'Wszystkie przesłane pliki', tone: 'from-[oklch(0.70_0.14_166)] to-[oklch(0.55_0.12_190)]' },
          { href: '/client/help', icon: Bot, title: 'Zapytaj AI', desc: 'Odpowiedzi na pytania o podatki', tone: 'from-[oklch(0.55_0.15_262)] to-[oklch(0.40_0.13_262)]' },
          { href: '/integrations', icon: MessageSquare, title: 'Integracje', desc: 'Połącz bank, KSeF i komunikatory', tone: 'from-[oklch(0.80_0.12_85)] to-[oklch(0.68_0.13_60)]' },
        ].map(({ href, icon: Icon, title, desc, tone }) => (
          <Link
            key={title}
            href={href}
            className="group relative flex items-center gap-4 overflow-hidden rounded-2xl border border-border/80 bg-card p-5 shadow-soft transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lift"
          >
            <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${tone} text-white shadow-[0_8px_18px_-8px_oklch(0.3_0.08_262/0.6)]`}>
              <Icon className="h-5 w-5" />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="font-semibold tracking-tight">{title}</span>
              <span className="truncate text-sm text-muted-foreground">{desc}</span>
            </span>
            <ChevronRight className="ml-auto h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
          </Link>
        ))}
      </div>

      {/* Taxes Section */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-primary" />
            Podatki i płatności do zapłaty
          </CardTitle>
          <CardDescription>
            Kwoty zatwierdzone przez księgową
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 md:grid-cols-3">
            {/* ZUS */}
            <div className="p-4 rounded-lg border bg-card">
              <div className="flex items-center justify-between mb-2">
                <span className="font-semibold">ZUS</span>
                {period?.zus_approved ? (
                  <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">
                    Zatwierdzone
                  </Badge>
                ) : (
                  <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200">
                    W przygotowaniu
                  </Badge>
                )}
              </div>
              {period?.zus_approved && period.zus_amount ? (
                <>
                  <p className="text-2xl font-bold text-foreground">
                    {period.zus_amount.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' })}
                  </p>
                  <div className="flex items-center gap-2 mt-2 text-sm text-muted-foreground">
                    <Clock className="h-4 w-4" />
                    <span>Termin: {period.zus_due_date ? new Date(period.zus_due_date).toLocaleDateString('pl-PL') : '-'}</span>
                  </div>
                  {period.zus_paid ? (
                    <Badge className="mt-2 bg-emerald-500">Opłacone</Badge>
                  ) : (
                    <Button size="sm" className="mt-3 w-full" onClick={() => setOpenPaymentModal('zus')}>
                      <BanknoteIcon className="h-4 w-4 mr-2" />
                      Zapłać
                    </Button>
                  )}
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Kwota nie została jeszcze zatwierdzona przez księgową.
                </p>
              )}
            </div>
            
            {/* VAT */}
            <div className="p-4 rounded-lg border bg-card">
              <div className="flex items-center justify-between mb-2">
                <span className="font-semibold">VAT</span>
                {period?.vat_approved ? (
                  <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">
                    Zatwierdzone
                  </Badge>
                ) : (
                  <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200">
                    W przygotowaniu
                  </Badge>
                )}
              </div>
              {period?.vat_approved && period.vat_amount ? (
                <>
                  <p className="text-2xl font-bold text-foreground">
                    {period.vat_amount.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' })}
                  </p>
                  <div className="flex items-center gap-2 mt-2 text-sm text-muted-foreground">
                    <Clock className="h-4 w-4" />
                    <span>Termin: {period.vat_due_date ? new Date(period.vat_due_date).toLocaleDateString('pl-PL') : '-'}</span>
                  </div>
                  {period.vat_paid ? (
                    <Badge className="mt-2 bg-emerald-500">Opłacone</Badge>
                  ) : (
                    <Button size="sm" className="mt-3 w-full" onClick={() => setOpenPaymentModal('vat')}>
                      <BanknoteIcon className="h-4 w-4 mr-2" />
                      Zapłać
                    </Button>
                  )}
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Kwota nie została jeszcze zatwierdzona przez księgową.
                </p>
              )}
            </div>
            
            {/* PIT */}
            <div className="p-4 rounded-lg border bg-card">
              <div className="flex items-center justify-between mb-2">
                <span className="font-semibold">PIT</span>
                {period?.pit_approved ? (
                  <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">
                    Zatwierdzone
                  </Badge>
                ) : (
                  <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200">
                    W przygotowaniu
                  </Badge>
                )}
              </div>
              {period?.pit_approved && period.pit_amount ? (
                <>
                  <p className="text-2xl font-bold text-foreground">
                    {period.pit_amount.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' })}
                  </p>
                  <div className="flex items-center gap-2 mt-2 text-sm text-muted-foreground">
                    <Clock className="h-4 w-4" />
                    <span>Termin: {period.pit_due_date ? new Date(period.pit_due_date).toLocaleDateString('pl-PL') : '-'}</span>
                  </div>
                  {period.pit_paid ? (
                    <Badge className="mt-2 bg-emerald-500">Opłacone</Badge>
                  ) : (
                    <Button size="sm" className="mt-3 w-full" onClick={() => setOpenPaymentModal('pit')}>
                      <BanknoteIcon className="h-4 w-4 mr-2" />
                      Zapłać
                    </Button>
                  )}
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Kwota nie została jeszcze zatwierdzona przez księgową.
                </p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
      
      {/* Insurance Policies */}
      <Card className="border-blue-100">
        <CardContent className="p-4">
          <div className="flex items-center gap-3 mb-3">
            <div className="p-2 rounded-lg bg-blue-50">
              <Shield className="h-5 w-5 text-blue-600" />
            </div>
            <div>
              <p className="font-medium text-sm">Polisy ubezpieczeniowe</p>
              <p className="text-xs text-muted-foreground">OC, AC, firma, życie</p>
            </div>
          </div>
          <Button size="sm" variant="outline" className="w-full" asChild>
            <Link href="/client/insurance">Zobacz polisy</Link>
          </Button>
        </CardContent>
      </Card>
      
      {/* Two Column Layout */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Recent Invoices */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-lg">Ostatnie faktury</CardTitle>
              <Button variant="outline" size="sm" asChild>
                <Link href="/invoices">
                  Zobacz wszystkie
                  <ArrowRight className="h-4 w-4 ml-1" />
                </Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {invoices.slice(0, 3).map((invoice) => (
              <div 
                key={invoice.id}
                className="flex items-center justify-between p-3 rounded-lg border bg-card hover:bg-muted/50 cursor-pointer transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-blue-50">
                    <FileText className="h-4 w-4 text-blue-600" />
                  </div>
                  <div>
                    <p className="font-medium text-sm">{invoice.invoice_number}</p>
                    <p className="text-xs text-muted-foreground">{invoice.description}</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="font-semibold text-sm">
                    {invoice.gross_amount.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' })}
                  </p>
                  <Badge 
                    variant="outline" 
                    className={`text-xs ${
                      invoice.status === 'paid' ? 'bg-emerald-50 text-emerald-700' :
                      invoice.status === 'draft' ? 'bg-amber-50 text-amber-700' :
                      'bg-blue-50 text-blue-700'
                    }`}
                  >
                    {invoice.status === 'paid' ? 'Opłacona' :
                     invoice.status === 'draft' ? 'Robocza' :
                     invoice.status === 'issued' ? 'Wystawiona' : invoice.status}
                  </Badge>
                </div>
              </div>
            ))}
            {invoices.length === 0 && (
              <div className="text-center py-6 text-muted-foreground">
                <FileText className="h-8 w-8 mx-auto mb-2 opacity-50" />
                <p>Brak faktur</p>
              </div>
            )}
          </CardContent>
        </Card>
        
        {/* Recent Documents */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-lg">Ostatnie dokumenty</CardTitle>
              <Button variant="outline" size="sm" asChild>
                <Link href="/client/documents">
                  Zobacz wszystkie
                  <ArrowRight className="h-4 w-4 ml-1" />
                </Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {documents.slice(0, 3).map((doc) => (
              <div 
                key={doc.id}
                className="flex items-center justify-between p-3 rounded-lg border bg-card hover:bg-muted/50 cursor-pointer transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className={`p-2 rounded-lg ${
                    doc.status === 'approved' ? 'bg-emerald-50' :
                    doc.status === 'unreadable' ? 'bg-red-50' :
                    'bg-amber-50'
                  }`}>
                    <FileCheck className={`h-4 w-4 ${
                      doc.status === 'approved' ? 'text-emerald-600' :
                      doc.status === 'unreadable' ? 'text-red-600' :
                      'text-amber-600'
                    }`} />
                  </div>
                  <div>
                    <p className="font-medium text-sm truncate max-w-[150px]">{doc.file_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {doc.ai_contractor_name || doc.ai_category || 'Dokument'}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  {doc.ai_gross_amount && (
                    <p className="font-semibold text-sm">
                      {doc.ai_gross_amount.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' })}
                    </p>
                  )}
                  <Badge 
                    variant="outline" 
                    className={`text-xs ${
                      doc.status === 'approved' ? 'bg-emerald-50 text-emerald-700' :
                      doc.status === 'unreadable' ? 'bg-red-50 text-red-700' :
                      doc.status === 'needs_approval' ? 'bg-amber-50 text-amber-700' :
                      'bg-blue-50 text-blue-700'
                    }`}
                  >
                    {doc.status === 'approved' ? 'Zatwierdzony' :
                     doc.status === 'unreadable' ? 'Nieczytelny' :
                     doc.status === 'needs_approval' ? 'Do zatwierdzenia' :
                     doc.status === 'ai_recognized' ? 'Rozpoznany' : doc.status}
                  </Badge>
                </div>
              </div>
            ))}
            {documents.length === 0 && (
              <div className="text-center py-6 text-muted-foreground">
                <FileCheck className="h-8 w-8 mx-auto mb-2 opacity-50" />
                <p>Brak dokumentów</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
      
      {/* Confirm Documents Button */}
      {period && !period.documents_confirmed && (
        <Card className="border-primary/50 bg-primary/5">
          <CardContent className="p-6">
            <div className="flex flex-col md:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="p-3 rounded-full bg-primary/10">
                  <CheckCircle2 className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold">Potwierdź komplet dokumentów</h3>
                  <p className="text-sm text-muted-foreground">
                    Gdy dodasz wszystkie dokumenty za maj 2026, kliknij przycisk poniżej
                  </p>
                </div>
              </div>
              <Button size="lg" disabled={missingDocs.length > 0}>
                <CheckCircle2 className="h-5 w-5 mr-2" />
                Potwierdzam komplet dokumentów
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Payment Modal */}
      <Dialog open={!!openPaymentModal} onOpenChange={(open) => !open && setOpenPaymentModal(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {openPaymentModal === 'zus' && 'Płatność ZUS'}
              {openPaymentModal === 'vat' && 'Płatność VAT'}
              {openPaymentModal === 'pit' && 'Płatność PIT'}
            </DialogTitle>
            <DialogDescription>
              Dane do przelew dla wybranego podatku
            </DialogDescription>
          </DialogHeader>

          {period && (
            <div className="space-y-4">
              {/* Amount */}
              <div className="p-4 rounded-lg bg-blue-50 border border-blue-200">
                <p className="text-sm text-muted-foreground mb-1">Kwota do zapłaty</p>
                <p className="text-2xl font-bold">
                  {(
                    openPaymentModal === 'zus' ? period.zus_amount :
                    openPaymentModal === 'vat' ? period.vat_amount :
                    period.pit_amount
                  )?.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' })}
                </p>
              </div>

              {/* Due Date */}
              <div>
                <p className="text-sm text-muted-foreground mb-1">Termin płatności</p>
                <p className="font-semibold">
                  {new Date(
                    openPaymentModal === 'zus' ? period.zus_due_date :
                    openPaymentModal === 'vat' ? period.vat_due_date :
                    period.pit_due_date
                  ).toLocaleDateString('pl-PL')}
                </p>
              </div>

              {/* Bank Account Info */}
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">Dane do przelew:</p>
                <div className="p-3 rounded-lg bg-gray-50 border font-mono text-sm space-y-2">
                  <div className="flex items-center justify-between">
                    <span>Rachunek: PL61109010140000</span>
                    <Button 
                      size="icon" 
                      variant="ghost" 
                      className="h-6 w-6"
                      onClick={() => {
                        navigator.clipboard.writeText('PL61109010140000')
                        setCopiedField('account')
                        setTimeout(() => setCopiedField(null), 2000)
                      }}
                    >
                      {copiedField === 'account' ? (
                        <Check className="h-3 w-3 text-green-600" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </Button>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Bank: PKO BP</span>
                    <Button 
                      size="icon" 
                      variant="ghost" 
                      className="h-6 w-6"
                      onClick={() => {
                        navigator.clipboard.writeText('PKO BP')
                        setCopiedField('bank')
                        setTimeout(() => setCopiedField(null), 2000)
                      }}
                    >
                      {copiedField === 'bank' ? (
                        <Check className="h-3 w-3 text-green-600" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </Button>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Tytuł: {openPaymentModal?.toUpperCase()} {new Date().getFullYear()}</span>
                    <Button 
                      size="icon" 
                      variant="ghost" 
                      className="h-6 w-6"
                      onClick={() => {
                        navigator.clipboard.writeText(`${openPaymentModal?.toUpperCase()} ${new Date().getFullYear()}`)
                        setCopiedField('title')
                        setTimeout(() => setCopiedField(null), 2000)
                      }}
                    >
                      {copiedField === 'title' ? (
                        <Check className="h-3 w-3 text-green-600" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </Button>
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="flex gap-2">
                <Button 
                  className="flex-1"
                  onClick={() => {
                    toast.success('Wyślijmy potwierdzenie do księgowej')
                    setOpenPaymentModal(null)
                  }}
                >
                  <Check className="h-4 w-4 mr-2" />
                  Potwierdzam płatność
                </Button>
                <Button 
                  variant="outline" 
                  className="flex-1"
                  onClick={() => setOpenPaymentModal(null)}
                >
                  Anuluj
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
