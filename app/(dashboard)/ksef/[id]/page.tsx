'use client'

import { PersonOverlapBanner } from '@/components/hr/person-overlaps'
import { ApprovalPanel } from '@/components/approvals/approval-panel'
import { RecordComments } from '@/components/comments/record-comments'
import { use, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useBackLabel } from '@/components/nav/back-nav'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Camera, Copy, Download, FileText, Printer, AlertTriangle, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InvoicePaymentsPanel } from '@/components/invoicing/invoice-payments-panel'
import { InvoiceAttachmentsPanel } from '@/components/invoicing/invoice-attachments-panel'
import { InvoiceCategoryPicker } from '@/components/invoicing/invoice-category-picker'
import { InvoiceCostSpreadPicker } from '@/components/invoicing/invoice-cost-spread-picker'
import { PurchaseBankPanel } from '@/components/invoicing/purchase-bank-panel'
import { PurchaseRelatedInvoice } from '@/components/invoicing/purchase-related-invoice'
import { PurchaseProjectPicker } from '@/components/invoicing/purchase-project-picker'
import { PurchaseWzPanel } from '@/components/purchases/purchase-wz-panel'
import { PhotoPurchasePanel, type PhotoFile } from '@/components/invoicing/photo-purchase-panel'
import { DescribeBanner, type DescribeInfo } from '@/components/invoicing/purchase-describe'
import { PurchaseNoticeBanner } from '@/components/purchases/purchase-notices'
import { useModuleEnabled } from '@/lib/use-company-access'
import { invoiceFileName, printWithFileName } from '@/lib/invoicing/print-name'
import { PrintPdfButtons } from '@/components/invoicing/print-pdf-buttons'
import { InvoicePreview } from '@/components/invoicing/invoice-preview'
import { faToPreview } from '@/lib/ksef/fa-preview'
import { useFollowCompany } from '@/lib/use-follow-company'
import { parseFaXml, kindLabel, ksefVerificationUrl, type FaInvoice, type FaParty } from '@/lib/ksef/fa-xml'
import { MD_T } from '@/lib/invoicing/misk-delivery-texts'

interface Meta {
  id: string
  ksef_number: string
  invoice_number: string
  issue_date: string | null
  seller_nip: string | null
  invoice_hash: string | null
  acquisition_date: string | null
  subject_type?: string | null
  company_id: string
  category_id?: string | null
  scope_id?: string | null
  store_id?: string | null
  vehicle_id?: string | null
  project_id?: string | null
  cost_split?: boolean
  cost_spread?: string | null
  spread_months?: number | null
  spread_start?: string | null
  /** 'photo' = faktura / paragon dodany zdjęciem (poza KSeF), opisany przez AI */
  origin?: string | null
  seller_name?: string | null
  gross_amount?: number | string | null
  currency?: string | null
  payment_status?: string | null
  paid_amount?: number | string | null
  payment_method?: string | null
  refund_status?: string | null
  ai_description?: string | null
  category_ai?: boolean | null
  project_ai?: boolean | null
  kpir_category?: string | null
  description_status?: string | null
}

const fmt = (v: number | string | undefined, cur?: string) => {
  if (v === undefined || v === '') return ''
  const n = Number(v)
  if (!Number.isFinite(n)) return String(v)
  return new Intl.NumberFormat('pl-PL', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    ...(cur ? { style: 'currency', currency: cur } : {}),
  }).format(n)
}

function Party({ title, p }: { title: string; p: FaParty }) {
  return (
    <div className="space-y-1">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{title}</p>
      <p className="font-semibold leading-snug">{p.name ?? '—'}</p>
      {p.address1 && <p className="text-sm">{p.address1}</p>}
      {p.address2 && <p className="text-sm">{p.address2}</p>}
      {p.nip && <p className="text-sm">NIP: {p.nip}</p>}
      {!p.nip && p.idOther && <p className="text-sm">ID: {p.idOther}</p>}
      {(p.email || p.phone) && <p className="text-xs text-muted-foreground">{[p.email, p.phone].filter(Boolean).join(' · ')}</p>}
      {p.role && <p className="text-xs text-muted-foreground">Rola: {p.role}</p>}
    </div>
  )
}

export default function KsefInvoicePreviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ from?: string; back?: string }>
}) {
  const { id } = use(params)
  const sp = use(searchParams)
  const fromInvoices = sp.from === 'invoices'
  const fromReports = sp.from === 'reports'
  const router = useRouter()
  // Dokładny adres listy (zakładka, miesiąc, strona), z której otwarto fakturę
  const backHref =
    sp.back && sp.back.startsWith('/') && !sp.back.startsWith('//')
      ? sp.back
      : fromInvoices
        ? '/invoices?tab=purchases'
        : fromReports
          ? '/client/reports'
          : '/ksef'
  // Napis na strzałce: dokąd wraca
  const backPath = backHref.split('?')[0]
  const backLabel = backPath.startsWith('/client/documents')
    ? 'Moje dokumenty'
    : backPath.startsWith('/invoices/bank')
      ? 'Rachunki firmy'
      : backPath.startsWith('/integrations/payu')
        ? 'PayU'
        : backPath.startsWith('/client/reports')
          ? 'Zestawienia'
          : backPath === '/ksef'
            ? 'Faktury z KSeF'
            : backPath.startsWith('/invoices') || fromInvoices
              ? 'Faktury'
              : 'Wstecz'
  // Strzałka cofa tam, skąd przyszedł użytkownik (components/nav/back-nav.tsx)
  const arrowLabel = useBackLabel(backHref, backLabel)
  const [meta, setMeta] = useState<Meta | null>(null)
  const [photo, setPhoto] = useState<PhotoFile | null>(null)
  const [describeInfo, setDescribeInfo] = useState<DescribeInfo | null>(null)
  // Poprawka odczytu zdjęcia: XML i kwoty od nowa
  const [reload, setReload] = useState(0)
  // zapowiedź zakupu połączona z fakturą: podpowiedź zastępuje zwykły baner „Do opisu”
  const [noticeStatus, setNoticeStatus] = useState<string | null>(null)
  // Moduł „Projekty i zakresy” wyłączony w firmie: bez wyboru projektu i zakresu
  const projectsOn = useModuleEnabled(meta?.company_id, 'projects')
  const { mismatch } = useFollowCompany(meta?.company_id, backHref)
  const [xml, setXml] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [appInvoiceId, setAppInvoiceId] = useState<string | null>(null)
  const [sellerLogo, setSellerLogo] = useState<string | null>(null)
  const docRef = useRef<HTMLDivElement>(null)
  const showAppFooter = useModuleEnabled(meta?.company_id, 'app_footer')

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const m = await fetch(`/api/ksef/inbox/${id}`, { cache: 'no-store' }).then(async r => {
          const j = await r.json()
          if (!r.ok) throw new Error(j.error)
          return j as { invoice: Meta; photo?: PhotoFile | null; describe?: DescribeInfo | null; app_invoice_id?: string | null; seller_logo?: string | null }
        })
        if (cancelled) return
        // Faktura wystawiona w aplikacji (wróciła z KSeF): pokazujemy oryginał z aplikacji, ten sam wygląd i PDF
        if (m.app_invoice_id) {
          setAppInvoiceId(m.app_invoice_id)
          router.replace(`/invoices/sales/${m.app_invoice_id}?back=${encodeURIComponent(backHref)}`)
          return
        }
        setMeta(m.invoice)
        setSellerLogo(m.seller_logo ?? null)
        setPhoto(m.photo ?? null)
        setDescribeInfo(m.describe ?? null)
        const r = await fetch(`/api/ksef/inbox/${id}/xml`, { cache: 'no-store' })
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'Nie udało się pobrać XML')
        const text = await r.text()
        if (!cancelled) setXml(text)
      } catch (e) {
        if (!cancelled) setError((e as Error).message)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [id, reload])

  const fa: FaInvoice | null = useMemo(() => {
    if (!xml) return null
    try {
      return parseFaXml(xml)
    } catch {
      return null
    }
  }, [xml])

  const fromPhoto = meta?.origin === 'photo'
  // Faktura wystawiona przez sprzedawcę w MiSK i dostarczona od razu (poza KSeF)
  const fromMisk = meta?.origin === 'misk'
  const verifyUrl = meta && !fromPhoto && !fromMisk ? ksefVerificationUrl(meta.seller_nip, fa?.issueDate ?? meta.issue_date, meta.invoice_hash) : null
  // Faktura sprzedaży firmy (wystawiona poza aplikacją): ten sam szablon premium co faktury z aplikacji
  // (podgląd, druk, „Pobierz PDF”) z kodem QR KSeF. Faktury zakupowe zostają w widoku KSeF.
  const preview = useMemo(
    () =>
      fa && meta && meta.subject_type === 'Subject1'
        ? faToPreview(fa, {
            id: meta.id,
            company_id: meta.company_id,
            ksef_number: meta.ksef_number,
            invoice_number: meta.invoice_number,
            issue_date: meta.issue_date,
            payment_status: meta.payment_status,
            paid_amount: meta.paid_amount,
            // Kod QR KSeF tylko w wersji polskiej (KSeF to system PL)
            ksef_qr_url: null,
            seller_logo: sellerLogo,
          })
        : null,
    [fa, meta, sellerLogo],
  )

  // Dokument innej firmy niż aktywna (przełączanie w toku albo firma zmieniona w nagłówku): nie pokazujemy go
  if (mismatch) return <p className="text-sm text-muted-foreground">Przełączam firmę…</p>
  if (appInvoiceId) return <p className="text-sm text-muted-foreground">Відкриваю рахунок, виставлений у програмі…</p>

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Button variant="ghost" className="-ml-2" asChild>
          <Link href={backHref}>
            <ArrowLeft className="mr-2 h-4 w-4" /> {arrowLabel}
          </Link>
        </Button>
        <div className="flex flex-wrap gap-2">
          {meta?.subject_type === 'Subject1' && !(fa?.kind ?? '').startsWith('KOR') && (
            <Button variant="outline" asChild>
              <Link href={`/invoices/new?kopia=${id}&zrodlo=ksef`} title="Nowa faktura z tym samym nabywcą i pozycjami, z dzisiejszą datą">
                <Copy className="mr-2 h-4 w-4" /> Wystaw ponownie
              </Link>
            </Button>
          )}
          {!fromPhoto && (
            <Button variant="outline" asChild disabled={!xml}>
              <a href={`/api/ksef/inbox/${id}/xml?download=1`}>
                <Download className="mr-2 h-4 w-4" /> XML
              </a>
            </Button>
          )}
          {preview ? (
            <PrintPdfButtons target={docRef} fileName={invoiceFileName(fa?.number ?? meta?.invoice_number, fa?.buyer.name)} primary="print" />
          ) : (
            <Button onClick={() => printWithFileName(invoiceFileName(fa?.number ?? meta?.invoice_number, meta?.subject_type === 'Subject1' ? fa?.buyer.name : fa?.seller.name))} disabled={!fa}>
              <Printer className="mr-2 h-4 w-4" /> Drukuj / zapisz PDF
            </Button>
          )}
        </div>
      </div>

      {meta?.subject_type === 'Subject2' && <PersonOverlapBanner companyId={meta.company_id} invoiceId={meta.id} />}

      {meta?.subject_type === 'Subject2' && (
        <div className="mx-auto max-w-4xl print:hidden">
          <ApprovalPanel key={`appr-${reload}`} type="ksef" id={id} />
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </div>
      )}
      {!error && !fa && <p className="text-sm text-muted-foreground">{fromMisk ? 'Wczytuję fakturę…' : 'Pobieram fakturę z KSeF…'}</p>}
      {xml && !fa && !error && <p className="text-sm text-destructive">Nie udało się odczytać pliku XML.</p>}

      {fa && meta && preview && (
        <>
          <div className="mx-auto flex max-w-[210mm] flex-wrap items-center gap-3 text-xs text-muted-foreground print:hidden">
            <p className="flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5" />
              {fromPhoto
                ? 'Рахунок, доданий фото, показано в шаблоні MiSK.'
                : 'Рахунок продажу в шаблоні MiSK.'}
            </p>
            {fa.correction && (
              <p>
                Korekta faktury {fa.correction.originalNumbers.join(', ') || '—'}
                {fa.correction.reason ? ` · przyczyna: ${fa.correction.reason}` : ''}
              </p>
            )}
          </div>
          <div className="rounded-lg border bg-neutral-100 p-4 print:border-0 print:bg-white print:p-0 dark:bg-neutral-900">
            <div ref={docRef}>
              <InvoicePreview invoice={preview.invoice} items={preview.items} showAppFooter={showAppFooter} />
            </div>
          </div>
        </>
      )}

      {fa && meta && !preview && (
        <article className="ksef-print mx-auto max-w-4xl rounded-lg border bg-card p-6 text-card-foreground shadow-sm sm:p-10 print:max-w-none print:rounded-none print:border-0 print:p-0 print:shadow-none">
          <header className="flex flex-col justify-between gap-4 border-b pb-6 sm:flex-row">
            <div className="flex items-start gap-4">
              {fromPhoto && photo?.file_url && (
                // Podgląd zdjęcia przy numerze faktury – kliknięcie otwiera oryginał w nowej karcie
                <a
                  href={photo.file_url}
                  target="_blank"
                  rel="noreferrer"
                  title="Otwórz zdjęcie faktury"
                  className="group relative block h-20 w-16 shrink-0 overflow-hidden rounded-md border bg-muted shadow-sm transition hover:ring-2 hover:ring-primary print:hidden"
                >
                  {photo.mime_type?.startsWith('image/') ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={photo.file_url} alt="Zdjęcie faktury" className="h-full w-full object-cover" />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center text-muted-foreground">
                      <FileText className="h-7 w-7" />
                    </span>
                  )}
                  <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-0.5 bg-black/60 py-0.5 text-[10px] font-medium text-white">
                    <Camera className="h-3 w-3" /> Zdjęcie
                  </span>
                </a>
              )}
              <div>
                <p className="text-sm text-muted-foreground">{kindLabel(fa.kind)}</p>
                <h1 className="text-2xl font-semibold tracking-tight">{fa.number ?? meta.invoice_number}</h1>
                <p className="mt-1 break-all font-mono text-xs text-muted-foreground">
                  {fromPhoto ? 'Dodana zdjęciem – poza KSeF' : fromMisk ? MD_T.detailNumber : `Numer KSeF: ${meta.ksef_number}`}
                </p>
              </div>
            </div>
            <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-1 text-sm sm:text-right">
              <dt className="text-muted-foreground">Data wystawienia</dt>
              <dd>{fa.issueDate ?? '—'}</dd>
              {fa.issuePlace && (
                <>
                  <dt className="text-muted-foreground">Miejsce</dt>
                  <dd>{fa.issuePlace}</dd>
                </>
              )}
              {(fa.saleDate || fa.salePeriod) && (
                <>
                  <dt className="text-muted-foreground">Data sprzedaży</dt>
                  <dd>{fa.saleDate ?? `${fa.salePeriod?.from ?? ''} – ${fa.salePeriod?.to ?? ''}`}</dd>
                </>
              )}
              <dt className="text-muted-foreground">Waluta</dt>
              <dd>{fa.currency}</dd>
            </dl>
          </header>

          {fa.correction && (
            <div className="mt-4 rounded-md bg-muted px-4 py-2 text-sm">
              Korekta faktury {fa.correction.originalNumbers.join(', ') || '—'}
              {fa.correction.reason ? ` · przyczyna: ${fa.correction.reason}` : ''}
            </div>
          )}

          <section className="grid gap-6 py-6 sm:grid-cols-2">
            <Party title="Sprzedawca" p={fa.seller} />
            <Party title="Nabywca" p={fa.buyer} />
            {fa.others.map((o, i) => (
              <Party key={i} title="Podmiot trzeci" p={o} />
            ))}
          </section>

          <section className="overflow-x-auto">
            <table className="ksef-lines w-full text-sm">
              <thead>
                <tr className="border-y bg-muted/50 text-left text-xs text-muted-foreground">
                  <th className="px-2 py-2 font-medium">Lp.</th>
                  <th className="px-2 py-2 font-medium">Nazwa</th>
                  <th className="px-2 py-2 text-right font-medium">Ilość</th>
                  <th className="px-2 py-2 font-medium">J.m.</th>
                  <th className="px-2 py-2 text-right font-medium">Cena {fa.lines.some(l => l.unitGross) && !fa.lines.some(l => l.unitNet) ? 'brutto' : 'netto'}</th>
                  <th className="px-2 py-2 text-right font-medium">VAT</th>
                  <th className="px-2 py-2 text-right font-medium">Wartość {fa.lines.some(l => l.net) ? 'netto' : 'brutto'}</th>
                </tr>
              </thead>
              <tbody>
                {fa.lines.map(l => (
                  <tr key={l.no} className="border-b align-top">
                    <td className="px-2 py-2 tabular-nums">{l.no}</td>
                    <td className="px-2 py-2">{l.name}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{l.qty}</td>
                    <td className="px-2 py-2">{l.unit}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{fmt(l.unitNet ?? l.unitGross)}</td>
                    <td className="px-2 py-2 text-right">{l.rate && /^\d+$/.test(l.rate) ? `${l.rate}%` : l.rate}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{fmt(l.net ?? l.gross)}</td>
                  </tr>
                ))}
                {fa.lines.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-2 py-4 text-center text-muted-foreground">
                      Faktura bez pozycji (np. zaliczka lub korekta).
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </section>

          <section className="mt-6 grid gap-6 sm:grid-cols-2">
            <div className="space-y-2 text-sm">
              {fa.payment && (
                <>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Płatność</p>
                  {fa.payment.method && <p>Sposób: {fa.payment.method}</p>}
                  {fa.payment.dueDates.length > 0 && <p>Termin: {fa.payment.dueDates.join(', ')}</p>}
                  {fa.payment.paid && <p>Zapłacono{fa.payment.paidDate ? ` ${fa.payment.paidDate}` : ''}</p>}
                  {fa.payment.accounts.map((a, i) => (
                    <p key={i} className="font-mono text-xs">
                      {a.number}
                      {a.bank ? ` (${a.bank})` : ''}
                    </p>
                  ))}
                </>
              )}
            </div>
            <div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-muted-foreground">
                    <th className="py-1 text-left font-medium">Stawka</th>
                    <th className="py-1 text-right font-medium">Netto</th>
                    <th className="py-1 text-right font-medium">VAT</th>
                  </tr>
                </thead>
                <tbody>
                  {fa.vatRows.map(r => (
                    <tr key={r.rate} className="border-t">
                      <td className="py-1">{r.rate}</td>
                      <td className="py-1 text-right tabular-nums">{fmt(r.net)}</td>
                      <td className="py-1 text-right tabular-nums">{fmt(r.vat)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-3 flex items-baseline justify-between border-t-2 border-foreground pt-2">
                <span className="font-medium">Do zapłaty</span>
                <span className="text-xl font-semibold tabular-nums">{fmt(fa.totalGross, fa.currency)}</span>
              </div>
            </div>
          </section>

          {(fa.notes.length > 0 || fa.footer || fa.registries) && (
            <section className="mt-6 space-y-1 border-t pt-4 text-xs text-muted-foreground">
              {fa.notes.map((n, i) => (
                <p key={i}>{n}</p>
              ))}
              {fa.footer && <p>{fa.footer}</p>}
              {fa.registries && (
                <p>
                  {[fa.registries.krs && `KRS ${fa.registries.krs}`, fa.registries.regon && `REGON ${fa.registries.regon}`, fa.registries.bdo && `BDO ${fa.registries.bdo}`]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
            </section>
          )}

          <footer className="mt-6 flex flex-col gap-1 border-t pt-4 text-xs text-muted-foreground">
            {fromPhoto ? (
              <p className="flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5" /> Odczyt zdjęcia faktury / paragonu (poza KSeF). Dokumentem jest oryginał ze zdjęcia.
              </p>
            ) : fromMisk ? (
              <p className="flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5" /> {MD_T.detailFooter}
              </p>
            ) : (
              <p className="flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5" /> Wizualizacja faktury z Krajowego Systemu e-Faktur. Dokumentem jest
                plik XML w KSeF.
              </p>
            )}
            {verifyUrl && (
              <p className="break-all">
                Weryfikacja: <a href={verifyUrl} className="underline">{verifyUrl}</a>
              </p>
            )}
          </footer>
        </article>
      )}

      {meta?.subject_type === 'Subject2' && (
        <div className="mx-auto max-w-4xl space-y-3 print:hidden">
          <PurchaseNoticeBanner key={`notice-${reload}`} invoiceId={id} onLoaded={setNoticeStatus} onDone={() => setReload(n => n + 1)} />
          {meta.description_status === 'to_describe' && describeInfo && noticeStatus !== 'suggested' && (
            <DescribeBanner invoiceId={id} info={describeInfo} projectId={meta.project_id ?? null} onDone={() => setReload(n => n + 1)} />
          )}
          {fromPhoto && (
            <PhotoPurchasePanel
              key={`${meta.id}-${reload}`}
              meta={meta as Meta & { invoice_number: string }}
              photo={photo}
              fa={fa}
              onChange={() => setReload(n => n + 1)}
            />
          )}
          {!meta.cost_split && (
            <InvoiceCategoryPicker
              invoiceId={id}
              companyId={meta.company_id}
              initial={meta.category_id ?? null}
              onChange={v => setMeta(m => (m ? { ...m, category_id: v } : m))}
            />
          )}
          {projectsOn && !meta.cost_split && (
            <InvoiceCategoryPicker kind="scopes" invoiceId={id} companyId={meta.company_id} initial={meta.scope_id ?? null} />
          )}
          <InvoiceCategoryPicker kind="stores" invoiceId={id} companyId={meta.company_id} initial={meta.store_id ?? null} />
          <InvoiceCategoryPicker kind="vehicles" invoiceId={id} companyId={meta.company_id} initial={meta.vehicle_id ?? null} />
          <InvoiceCostSpreadPicker
            invoiceId={id}
            companyId={meta.company_id}
            categoryId={meta.category_id ?? null}
            split={!!meta.cost_split}
            initial={meta}
          />
          {projectsOn && (
            <PurchaseProjectPicker
              key={`${meta.project_id ?? 'none'}-${reload}`}
              invoiceId={id}
              companyId={meta.company_id}
              initial={meta.project_id ?? null}
              split={!!meta.cost_split}
              onSplitChange={v => setMeta(m => (m ? { ...m, cost_split: v, ...(v ? { project_id: null } : {}) } : m))}
              onProjectChange={() => meta.description_status === 'to_describe' && setReload(n => n + 1)}
            />
          )}
          {projectsOn && <PurchaseWzPanel key={`wz-${reload}`} invoiceId={id} onApplied={() => setReload(n => n + 1)} />}
          <PurchaseRelatedInvoice key={`rel-${reload}`} id={id} />
          <PurchaseBankPanel id={id} />
          <RecordComments type="ksef" id={id} />
        </div>
      )}

      {meta?.subject_type === 'Subject1' && (
        <div className="mx-auto max-w-4xl space-y-4 print:hidden">
          <InvoicePaymentsPanel source="ksef" id={id} />
          <InvoiceAttachmentsPanel source="ksef" id={id} />
          <RecordComments type="ksef" id={id} />
        </div>
      )}
    </div>
  )
}
