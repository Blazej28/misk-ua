'use client'

import { APP_LOCALE } from '@/lib/country'
import { rememberListScroll, withBack } from '@/lib/list-scroll'
import { CommentCount } from '@/components/comments/comment-count'
import { REFUND_NOTE, SPOT_METHOD_LABEL, type SpotMethod } from '@/lib/invoicing/paid-on-spot-core'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { StickyXScroll } from '@/components/ui/sticky-x-scroll'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import {
  FileText,
  Upload,
  MoreHorizontal,
  Eye,
  Download,
  Building2,
  Loader2,
  ExternalLink,
  Landmark,
  FolderKanban,
  Link2,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Calculator,
  Trash2,
  Receipt,
  FolderOpen,
  Sparkles,
  Stamp,
  ClipboardCheck,
  UserPlus,
  FileSignature,
} from 'lucide-react'
import { ST } from '@/lib/stamps/texts'
import { TW } from '@/lib/hr/documents/to-worker-texts'
import { money } from '@/components/documents/document-links-dialog'
import { formatDate } from '@/lib/utils'
import { canMakeInvoiceFrom } from '@/components/documents/protocol-actions'
import { NA } from '@/lib/documents/next-actions-texts'
import { folderLabel } from '@/lib/contracts/folders'
import { RETYPE_KINDS, DOCS_SCROLL_KEY } from '@/components/client-documents/documents-model'
import type { ClientDocuments } from './use-client-documents'

export function DocumentsTable({ a }: { a: ClientDocuments }) {
  const {
    activeCompany,
    router,
    canFinance,
    viewOwnOnly,
    canInvoice,
    canSiteProtocols,
    setLinksDoc,
    filterFolder,
    setFilterFolder,
    setFolderDoc,
    setStampSource,
    setToWorker,
    canHr,
    setManageFolders,
    setNextDoc,
    docFolders,
    sortBy,
    setSortBy,
    setRetypeDoc,
    setDeleteImport,
    setRetypeValue,
    docComments,
    patchRecord,
    confirmRecord,
    moveToOwnCompany,
    deleteWhatsAppFile,
    deleteRecord,
    readTaxInfo,
    reanalyzing,
    reanalyzeRecord,
    invoicing,
    invoiceFromDoc,
    setMoveDoc,
    projectName,
    allDocuments,
    folderOf,
    folderCounts,
    folderChips,
    filteredDocuments,
    getStatusBadge,
    getCategoryLabel,
    getSourceIcon,
    openPreview,
  } = a
  return (
    <Card>
      <CardContent className="pt-6">
        {/* Teczki: każdy dokument w jakiejś teczce; przypisane na zielono, bez teczki na żółto */}
        <div className="mb-4 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-sm font-medium">Teczki:</span>
          <button
            type="button"
            onClick={() => setFilterFolder('')}
            className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${!filterFolder ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
          >
            Wszystkie {allDocuments.length}
          </button>
          {(folderCounts.get('none') ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => setFilterFolder(filterFolder === 'none' ? '' : 'none')}
              className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${filterFolder === 'none' ? 'border-amber-500 bg-amber-700 text-white' : 'border-amber-400 text-amber-800 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/40'}`}
              title="Dokumenty, które nie są jeszcze w żadnej teczce"
            >
              Bez teczki {folderCounts.get('none')}
            </button>
          )}
          {folderChips.map(f => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilterFolder(filterFolder === f.key ? '' : f.key)}
              className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${filterFolder === f.key ? 'border-emerald-600 bg-emerald-700 text-white' : 'border-emerald-300 text-emerald-800 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/40'}`}
            >
              {f.label} {folderCounts.get(f.key) ?? 0}
            </button>
          ))}
          {docFolders.ready && !viewOwnOnly && (
            <button
              type="button"
              onClick={() => setManageFolders(true)}
              className="rounded-full border border-dashed px-2.5 py-0.5 text-xs text-muted-foreground hover:bg-muted"
            >
              + Własne teczki
            </button>
          )}
        </div>
        {filteredDocuments.length === 0 ? (
          <div className="text-center py-12">
            <FileText className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium mb-2">Brak dokumentów</h3>
            <p className="text-muted-foreground mb-4">Nie znaleziono dokumentów dla tej firmy</p>
            <Button asChild>
              <a href="/client/documents?upload=1">
                <Upload className="h-4 w-4 mr-2" />
                Dodaj pierwszy dokument
              </a>
            </Button>
          </div>
        ) : (
          <StickyXScroll>
            {/* Zwarta tabela: mniejsze odstępy i zawijane długie nazwy, żeby Status i Akcje mieściły się bez przewijania */}
            <Table
              containerClassName="overflow-visible"
              className="text-[13px] [&_td]:px-2 [&_th]:px-2 [&_th]:tracking-normal"
            >
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" title="Źródło">
                    Źr.
                  </TableHead>
                  <TableHead>Nazwa / Opis</TableHead>
                  <TableHead>Kategoria</TableHead>
                  <TableHead>Teczka</TableHead>
                  <TableHead>
                    <button
                      type="button"
                      className="hover:text-foreground"
                      title="Sortuj po dacie dokumentu"
                      onClick={() => setSortBy(sortBy === 'doc_desc' ? 'doc_asc' : 'doc_desc')}
                    >
                      Dotyczy{' '}
                      {sortBy === 'doc_desc' ? '↓' : sortBy === 'doc_asc' ? '↑' : <span className="opacity-40">↕</span>}
                    </button>
                  </TableHead>
                  <TableHead>
                    <button
                      type="button"
                      className="hover:text-foreground"
                      title="Sortuj po dacie dodania"
                      onClick={() => setSortBy(sortBy === 'added_desc' ? 'added_asc' : 'added_desc')}
                    >
                      Dodano{' '}
                      {sortBy === 'added_desc' ? (
                        '↓'
                      ) : sortBy === 'added_asc' ? (
                        '↑'
                      ) : (
                        <span className="opacity-40">↕</span>
                      )}
                    </button>
                  </TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">
                    <span className="sr-only">Akcje</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredDocuments.map(doc => (
                  <TableRow
                    key={doc.id}
                    className={`cursor-pointer ${doc.record?.verification === 'to_verify' ? 'bg-red-50 hover:bg-red-100/70 dark:bg-red-950/30 dark:hover:bg-red-950/50' : ''}`}
                    onClick={() => openPreview(doc)}
                  >
                    <TableCell>{getSourceIcon(doc.source, doc.category)}</TableCell>
                    <TableCell className="min-w-[200px] max-w-[340px] whitespace-normal font-medium">
                      <div className="flex flex-col">
                        <span className="flex flex-wrap items-center gap-1.5 break-words [overflow-wrap:anywhere]">
                          {doc.file_name}
                          {doc.eSign && (
                            <a
                              href={doc.eSign.url ?? undefined}
                              target="_blank"
                              rel="noopener"
                              onClick={e => e.stopPropagation()}
                              title={`${ST.eSign.badgeTitle(doc.eSign.count, doc.eSign.at ? new Date(doc.eSign.at).toLocaleString(ST.locale, { dateStyle: 'short', timeStyle: 'short' }) : '')} – ${ST.eSign.downloadSigned}`}
                              className="inline-flex items-center gap-1 rounded-full border border-emerald-600 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
                            >
                              <FileSignature className="h-3 w-3" />
                              {ST.eSign.badge}
                            </a>
                          )}
                          <CommentCount counts={docComments[doc.id]} />
                        </span>
                        {doc.message_body && (
                          <span className="text-xs text-muted-foreground truncate max-w-[200px]">
                            {doc.message_body}
                          </span>
                        )}
                        {doc.record?.verification === 'to_verify' && (
                          <span
                            className="mt-1 flex items-start gap-1 text-xs font-normal text-red-700 dark:text-red-400"
                            title={doc.record.verificationNote ?? undefined}
                          >
                            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                            <span className="line-clamp-2 max-w-[360px]">
                              Do weryfikacji: {doc.record.verificationNote || 'nie widać, czy dotyczy firmy'}
                            </span>
                          </span>
                        )}
                        {doc.record?.verification === 'to_verify' && (
                          <button
                            type="button"
                            className="mt-1 inline-flex w-fit items-center gap-1 rounded border border-emerald-600 px-1.5 py-0.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
                            onClick={e => {
                              e.stopPropagation()
                              void confirmRecord(doc.record!.id)
                            }}
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            Zatwierdź – wszystko OK
                          </button>
                        )}
                        {doc.record?.verification === 'to_verify' &&
                          doc.file_url &&
                          doc.category !== 'note' &&
                          doc.category !== 'cash_report' && (
                            <button
                              type="button"
                              className="mt-1 inline-flex w-fit items-center gap-1 text-xs font-medium text-primary hover:underline disabled:opacity-50"
                              disabled={reanalyzing === doc.record.id}
                              onClick={e => {
                                e.stopPropagation()
                                void reanalyzeRecord(doc.record!.id)
                              }}
                            >
                              {reanalyzing === doc.record.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Sparkles className="h-3 w-3" />
                              )}
                              Przeanalizuj ponownie (AI)
                            </button>
                          )}
                        {doc.category === 'protocol' && canInvoice && canMakeInvoiceFrom(doc) && (
                          <button
                            type="button"
                            className="mt-1 inline-flex w-fit items-center gap-1 text-xs font-medium text-primary hover:underline disabled:opacity-50"
                            disabled={invoicing === doc.record?.id}
                            onClick={e => {
                              e.stopPropagation()
                              void invoiceFromDoc(doc)
                            }}
                          >
                            {invoicing === doc.record?.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Receipt className="h-3 w-3" />
                            )}
                            Wystaw fakturę z protokołu
                          </button>
                        )}
                        {doc.record && (
                          <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs font-normal [&>*]:max-w-full [&>*]:justify-start [&>*]:whitespace-normal [&>*]:text-left [&_svg]:shrink-0">
                            {doc.record.taxAuthority && (
                              <Badge
                                className="cursor-pointer gap-1 bg-violet-100 font-normal text-violet-800 hover:bg-violet-200 dark:bg-violet-500/15 dark:text-violet-300"
                                title="Otwórz «Податки та ЄСВ»"
                                onClick={e => {
                                  e.stopPropagation()
                                  router.push('/client/taxes')
                                }}
                              >
                                <Calculator className="h-3 w-3" />
                                Podatki: {doc.record.taxAuthority === 'zus' ? 'ZUS' : 'urząd'}
                              </Badge>
                            )}
                            {doc.record.invoiceLink && (
                              <Badge
                                variant="outline"
                                className={`gap-1 font-normal ${doc.record.invoiceLink.muted ? 'text-muted-foreground' : 'border-amber-400 text-amber-800 dark:text-amber-300'} ${doc.record.invoiceLink.href ? 'cursor-pointer' : ''}`}
                                onClick={e => {
                                  if (!doc.record?.invoiceLink?.href) return
                                  e.stopPropagation()
                                  const href = doc.record.invoiceLink.href
                                  // Dokument otwarty z listy: strzałka „Wstecz” wraca tu, w to samo miejsce
                                  if (/^\/(ksef|invoices\/sales)\//.test(href)) {
                                    rememberListScroll(DOCS_SCROLL_KEY)
                                    router.push(withBack(href))
                                  } else router.push(href)
                                }}
                              >
                                <FileText className="h-3 w-3" />
                                {doc.record.invoiceLink.label}
                              </Badge>
                            )}
                            {doc.record.payrollInfo && (
                              <Badge
                                variant="outline"
                                className="cursor-pointer gap-1 border-emerald-300 font-normal text-emerald-700 dark:text-emerald-400"
                                title="Lista jest zapisana w Kadry i płace → Płace → Listy wynagrodzeń"
                                onClick={e => {
                                  e.stopPropagation()
                                  router.push('/hr/payroll/lists')
                                }}
                              >
                                <CheckCircle2 className="h-3 w-3" />W Kadrach: {doc.record.payrollInfo} – otwórz
                              </Badge>
                            )}
                            {doc.record.taxInfo && (
                              <Badge
                                variant="outline"
                                className="gap-1 border-emerald-300 font-normal text-emerald-700 dark:text-emerald-400"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                {doc.record.taxInfo}
                              </Badge>
                            )}
                            {doc.record.amount !== null && (
                              <span className="text-muted-foreground">
                                {money(doc.record.amount, doc.record.currency ?? 'UAH')}
                              </span>
                            )}
                            {doc.record.counterparty && (
                              <span className="text-muted-foreground">· {doc.record.counterparty}</span>
                            )}
                            {doc.record.paymentMethod && doc.record.paymentMethod in SPOT_METHOD_LABEL && (
                              <Badge variant="outline" className="font-normal">
                                zapłacono: {SPOT_METHOD_LABEL[doc.record.paymentMethod as SpotMethod]}
                              </Badge>
                            )}
                            {doc.record.refundStatus === 'to_refund' && (
                              <Badge
                                className="bg-rose-100 font-normal text-rose-700 hover:bg-rose-100 dark:bg-rose-950 dark:text-rose-300"
                                title={REFUND_NOTE}
                              >
                                Brak na wyciągu – do zwrotu płacącemu
                              </Badge>
                            )}
                            {doc.record.refundStatus === 'refunded' && (
                              <span className="text-muted-foreground">· zwrócono płacącemu</span>
                            )}
                            {doc.record.projectId && (
                              <Badge variant="outline" className="gap-1 font-normal">
                                <FolderKanban className="h-3 w-3" />
                                {projectName(doc.record.projectId)}
                              </Badge>
                            )}
                            {doc.record.payment && (
                              <Badge className="gap-1 bg-green-100 font-normal text-green-700 hover:bg-green-100">
                                <Link2 className="h-3 w-3" />
                                Opłacony
                                {doc.record.payment.booking_date
                                  ? ` ${formatDate(doc.record.payment.booking_date)}`
                                  : ''}
                              </Badge>
                            )}
                            {doc.record.policyId && (
                              <Badge variant="outline" className="gap-1 font-normal">
                                <ShieldCheck className="h-3 w-3" />W „Moje polisy”
                              </Badge>
                            )}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="min-w-[80px] whitespace-normal">{getCategoryLabel(doc.category)}</TableCell>
                    <TableCell onClick={e => e.stopPropagation()}>
                      {(() => {
                        const uploader = doc.uploadedBy || (doc.sender_phone ? `WhatsApp ${doc.sender_phone}` : null)
                        const by = uploader ? (
                          <span
                            className="mt-1 block max-w-[10rem] truncate text-[11px] text-muted-foreground"
                            title={`Wrzucił(a): ${uploader}`}
                          >
                            Wrzucił(a): {uploader}
                          </span>
                        ) : null
                        const f = folderOf(doc)
                        const canFile = !!doc.record && docFolders.ready && !viewOwnOnly
                        const contract = doc.contractId ? docFolders.contracts.find(c => c.id === doc.contractId) : null
                        if (!f)
                          return (
                            <>
                              {canFile ? (
                                <button
                                  type="button"
                                  onClick={() => setFolderDoc(doc)}
                                  className="whitespace-nowrap rounded-full border border-amber-400 px-2 py-0.5 text-xs text-amber-800 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/40"
                                >
                                  Bez teczki – przypisz
                                </button>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                              {by}
                            </>
                          )
                        return (
                          <>
                            <button
                              type="button"
                              disabled={!canFile}
                              onClick={() => setFolderDoc(doc)}
                              title={
                                f.auto
                                  ? 'Teczka nadana automatycznie – kliknij, żeby zmienić'
                                  : 'Kliknij, żeby zmienić teczkę'
                              }
                              className="inline-flex max-w-[9rem] flex-col items-start rounded-md bg-emerald-50 px-2 py-0.5 text-left text-xs text-emerald-800 enabled:hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
                            >
                              <span className="font-medium">{folderLabel(f.key, docFolders.folders)}</span>
                              {contract && <span className="truncate text-[11px] opacity-80">→ {contract.title}</span>}
                            </button>
                            {by}
                          </>
                        )
                      })()}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {doc.period ? (
                        <span title={`${formatDate(doc.period.from)} – ${formatDate(doc.period.to)}`}>
                          {doc.period.from.slice(0, 7) === doc.period.to.slice(0, 7) ? (
                            new Date(doc.period.to).toLocaleDateString(APP_LOCALE, {
                              month: 'long',
                              year: 'numeric',
                              timeZone: 'UTC',
                            })
                          ) : (
                            <>
                              {formatDate(doc.period.from)} –<br />
                              {formatDate(doc.period.to)}
                            </>
                          )}
                        </span>
                      ) : doc.doc_date ? (
                        formatDate(doc.doc_date)
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {formatDate(doc.created_at)}
                    </TableCell>
                    <TableCell>{getStatusBadge(doc.status)}</TableCell>
                    <TableCell className="text-right" onClick={e => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Akcje">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => openPreview(doc)}>
                            {doc.bank ? <Landmark className="h-4 w-4 mr-2" /> : <Eye className="h-4 w-4 mr-2" />}
                            {doc.bank ? 'Otwórz operacje' : 'Podgląd'}
                          </DropdownMenuItem>
                          {doc.record && doc.category !== 'note' && doc.category !== 'cash_report' && activeCompany && (
                            <DropdownMenuItem onClick={() => setNextDoc(doc.record!.id)}>
                              <Sparkles className="h-4 w-4 mr-2 text-fuchsia-600" />
                              {NA.menuItem}
                            </DropdownMenuItem>
                          )}
                          {doc.record && docFolders.ready && !viewOwnOnly && (
                            <DropdownMenuItem onClick={() => setFolderDoc(doc)}>
                              <FolderOpen className="h-4 w-4 mr-2" />
                              Teczka i umowa
                            </DropdownMenuItem>
                          )}
                          {doc.record && (
                            <DropdownMenuItem onClick={() => setLinksDoc(doc.record!)}>
                              <Link2 className="h-4 w-4 mr-2" />
                              Projekt i płatność
                            </DropdownMenuItem>
                          )}
                          {doc.record && doc.category !== 'note' && doc.category !== 'cash_report' && (
                            <DropdownMenuItem
                              onClick={() => {
                                setRetypeValue(
                                  RETYPE_KINDS.some(k => k.value === doc.category) ? doc.category : 'other',
                                )
                                setRetypeDoc(doc)
                              }}
                            >
                              <FileText className="h-4 w-4 mr-2" />
                              Zmień rodzaj
                            </DropdownMenuItem>
                          )}
                          {doc.record && doc.file_url && doc.category !== 'note' && doc.category !== 'cash_report' && (
                            <DropdownMenuItem
                              disabled={reanalyzing === doc.record.id}
                              onClick={() => reanalyzeRecord(doc.record!.id)}
                            >
                              <Sparkles className="h-4 w-4 mr-2" />
                              Przeanalizuj ponownie (AI)
                            </DropdownMenuItem>
                          )}
                          {canInvoice && canMakeInvoiceFrom(doc) && (
                            <DropdownMenuItem
                              disabled={invoicing === doc.record!.id}
                              onClick={() => invoiceFromDoc(doc)}
                            >
                              <Receipt className="h-4 w-4 mr-2" />
                              Wystaw fakturę na podstawie
                            </DropdownMenuItem>
                          )}
                          {canSiteProtocols && canMakeInvoiceFrom(doc) && (
                            <DropdownMenuItem onClick={() => setMoveDoc({ id: doc.record!.id, name: doc.file_name })}>
                              <ClipboardCheck className="h-4 w-4 mr-2" />
                              Przenieś do Protokołów
                            </DropdownMenuItem>
                          )}
                          {doc.record?.refundStatus === 'to_refund' && (
                            <DropdownMenuItem
                              onClick={() =>
                                patchRecord(
                                  doc.record!.id,
                                  { refund_status: 'refunded' },
                                  'Oznaczono: zwrócono płacącemu',
                                )
                              }
                            >
                              <CheckCircle2 className="h-4 w-4 mr-2" />
                              Zwrócono płacącemu
                            </DropdownMenuItem>
                          )}
                          {doc.record?.verification === 'to_verify' &&
                            /(?:NIP nabywcy|код покупця) \d{8,10}/.test(doc.record.verificationNote ?? '') && (
                              <DropdownMenuItem onClick={() => moveToOwnCompany(doc.record!.id)}>
                                <Building2 className="h-4 w-4 mr-2" />
                                Перенести до фірми з кодом покупця
                              </DropdownMenuItem>
                            )}
                          {doc.record?.verification === 'to_verify' && (
                            <DropdownMenuItem
                              onClick={() =>
                                patchRecord(
                                  doc.record!.id,
                                  { verification_status: 'ok' },
                                  'Potwierdzono, że dokument dotyczy firmy',
                                )
                              }
                            >
                              <CheckCircle2 className="h-4 w-4 mr-2" />
                              Dotyczy firmy — potwierdź
                            </DropdownMenuItem>
                          )}
                          {doc.record &&
                            (['zus', 'us'] as const).map(a => (
                              <DropdownMenuItem
                                key={a}
                                onClick={() =>
                                  patchRecord(doc.record!.id, { tax_authority: a }, 'Przeniesiono do «Податки та ЄСВ»')
                                }
                              >
                                <Calculator className="h-4 w-4 mr-2" />
                                {a === 'zus' ? 'Przenieś do Podatki: ZUS' : 'Przenieś do Podatki: urząd'}
                              </DropdownMenuItem>
                            ))}
                          {doc.record && canFinance && /\.pdf$/i.test(doc.record.name || doc.file_name || '') && (
                            <DropdownMenuItem onClick={() => readTaxInfo(doc.record!.id)}>
                              <Calculator className="h-4 w-4 mr-2" />
                              Informacja podatkowa / lista płac: odczytaj
                            </DropdownMenuItem>
                          )}
                          {doc.record?.policyId && (
                            <DropdownMenuItem onClick={() => router.push('/client/insurance')}>
                              <ShieldCheck className="h-4 w-4 mr-2" />
                              Otwórz w „Moje polisy”
                            </DropdownMenuItem>
                          )}
                          {doc.record &&
                            doc.file_url &&
                            (doc.file_type === 'pdf' || /\.pdf$/i.test(doc.file_name || '')) && (
                              <DropdownMenuItem
                                onClick={() =>
                                  setStampSource({ kind: 'document', id: doc.record!.id, name: doc.file_name })
                                }
                              >
                                <Stamp className="h-4 w-4 mr-2" />
                                {ST.menuItem}
                              </DropdownMenuItem>
                            )}
                          {doc.record &&
                            doc.file_url &&
                            canHr &&
                            doc.category !== 'note' &&
                            doc.category !== 'cash_report' && (
                              <DropdownMenuItem
                                onClick={() => setToWorker({ id: doc.record!.id, name: doc.file_name })}
                              >
                                <UserPlus className="h-4 w-4 mr-2" />
                                {TW.menuItem}
                              </DropdownMenuItem>
                            )}
                          {doc.file_url && (
                            <DropdownMenuItem onClick={() => window.open(doc.file_url, '_blank')}>
                              <ExternalLink className="h-4 w-4 mr-2" />
                              Otwórz w nowej karcie
                            </DropdownMenuItem>
                          )}
                          {doc.file_url && (
                            <DropdownMenuItem
                              onClick={() => {
                                const a = document.createElement('a')
                                a.href = doc.file_url
                                a.download = doc.file_name
                                document.body.appendChild(a)
                                a.click()
                                document.body.removeChild(a)
                              }}
                            >
                              <Download className="h-4 w-4 mr-2" />
                              Pobierz
                            </DropdownMenuItem>
                          )}
                          {!doc.record && doc.source === 'whatsapp' && (
                            <DropdownMenuItem
                              className="text-red-600 focus:text-red-600"
                              onClick={() => deleteWhatsAppFile(doc.id, doc.file_name)}
                            >
                              <Trash2 className="h-4 w-4 mr-2" />
                              Видалити
                            </DropdownMenuItem>
                          )}
                          {doc.bank && (
                            <DropdownMenuItem
                              className="text-red-600 focus:text-red-600"
                              onClick={() => setDeleteImport(doc.bank!.importId)}
                            >
                              <Trash2 className="h-4 w-4 mr-2" />
                              Видалити виписку
                            </DropdownMenuItem>
                          )}
                          {doc.record && (
                            <DropdownMenuItem
                              className="text-red-600 focus:text-red-600"
                              onClick={() => deleteRecord(doc.record!.id, doc.file_name)}
                            >
                              <Trash2 className="h-4 w-4 mr-2" />
                              Usuń
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </StickyXScroll>
        )}
      </CardContent>
    </Card>
  )
}
