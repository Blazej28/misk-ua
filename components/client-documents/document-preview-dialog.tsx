'use client'

import { FILES_ROUTE_PREFIX, originalFileUrl } from '@/lib/storage/file-url'
import { RecordComments } from '@/components/comments/record-comments'
import { SPOT_METHOD_LABEL, type SpotMethod } from '@/lib/invoicing/paid-on-spot-core'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  FileText,
  Download,
  MessageSquare,
  Loader2,
  Phone,
  Clock,
  ExternalLink,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Link2,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  Ban,
  Forward,
  Receipt,
  Undo2,
} from 'lucide-react'
import { money } from '@/components/documents/document-links-dialog'
import { formatDate } from '@/lib/utils'
import { ClarifyAnswer } from '@/components/documents/flow-status'
import { commentable } from '@/components/client-documents/documents-model'
import type { ClientDocuments } from './use-client-documents'

export function DocumentPreviewDialog({ a }: { a: ClientDocuments }) {
  const {
    router,
    previewDoc,
    setPreviewDoc,
    imageZoom,
    setImageZoom,
    imageRotation,
    setImageRotation,
    imageError,
    setImageError,
    setLinksDoc,
    reloadDocComments,
    loadRecords,
    confirmRecord,
    deleteRecord,
    projectName,
    getStatusBadge,
    getCategoryLabel,
    docAction,
    forwardOpen,
    forwardPeople,
    forwardTo,
    setForwardTo,
    forwardNote,
    setForwardNote,
    previewToCost,
    previewReject,
    openForward,
    sendForward,
    closePreview,
  } = a
  return (
    <Dialog open={!!previewDoc} onOpenChange={open => !open && closePreview()}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto overflow-x-hidden overscroll-contain flex flex-col">
        <DialogHeader className="flex-shrink-0 min-w-0">
          <DialogTitle className="flex items-start gap-2 min-w-0 break-words [overflow-wrap:anywhere] pr-6">
            {previewDoc?.source === 'whatsapp' && (
              <MessageSquare className="h-5 w-5 shrink-0 text-green-700 dark:text-green-400" />
            )}
            <span className="min-w-0">{previewDoc?.file_name || 'Podgląd dokumentu'}</span>
          </DialogTitle>
        </DialogHeader>

        {previewDoc && (
          <div className="flex min-w-0 flex-col gap-4">
            {/* Akcje: co zrobić z dokumentem */}
            {previewDoc.record && (
              <div className="flex flex-col gap-2 flex-shrink-0">
                {previewDoc.record.verification === 'to_verify' && (
                  <div className="flex flex-col gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
                    <span className="flex items-start gap-1">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        Do weryfikacji: {previewDoc.record.verificationNote || 'nie widać, czy dotyczy firmy'}
                      </span>
                    </span>
                    <Button
                      size="sm"
                      className="w-fit bg-emerald-700 text-white hover:bg-emerald-800"
                      disabled={!!docAction}
                      onClick={() => void confirmRecord(previewDoc.record!.id)}
                    >
                      <CheckCircle2 className="h-4 w-4 mr-1" />
                      Zatwierdź – wszystko OK
                    </Button>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  {previewDoc.record.invoiceLink?.href && previewDoc.category !== 'sales_invoice' && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => router.push(previewDoc.record!.invoiceLink!.href!)}
                      title="Status płatności (do zapłaty / zapłacona) ustawiasz na liście Faktury → Zakupy"
                    >
                      <Receipt className="h-4 w-4 mr-1" />
                      Otwórz w Zakupach (płatność)
                    </Button>
                  )}
                  {!previewDoc.record.invoiceLink &&
                    ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(
                      previewDoc.media_content_type ?? '',
                    ) &&
                    previewDoc.category !== 'sales_invoice' && (
                      <Button size="sm" disabled={!!docAction} onClick={() => previewToCost(previewDoc)}>
                        {docAction === 'to_cost' ? (
                          <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                        ) : (
                          <Receipt className="h-4 w-4 mr-1" />
                        )}
                        Dodaj do kosztów
                      </Button>
                    )}
                  <Button size="sm" variant="outline" disabled={!!docAction} onClick={() => openForward(previewDoc)}>
                    <Forward className="h-4 w-4 mr-1" />
                    Przekaż do…
                  </Button>
                  <Button size="sm" variant="outline" disabled={!!docAction} onClick={() => previewReject(previewDoc)}>
                    {previewDoc.status === 'rejected' ? (
                      <Undo2 className="h-4 w-4 mr-1" />
                    ) : (
                      <Ban className="h-4 w-4 mr-1" />
                    )}
                    {previewDoc.status === 'rejected' ? 'Przywróć' : 'Odrzuć'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-red-600 hover:text-red-700"
                    disabled={!!docAction}
                    onClick={async () => {
                      const r = previewDoc.record!
                      if (await deleteRecord(r.id, previewDoc.file_name)) closePreview()
                    }}
                  >
                    <Trash2 className="h-4 w-4 mr-1" />
                    Usuń
                  </Button>
                </div>
                {forwardOpen && (
                  <div className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center">
                    <select
                      className="h-9 rounded-md border bg-background px-2 text-sm"
                      value={forwardTo}
                      onChange={e => setForwardTo(e.target.value)}
                    >
                      <option value="">
                        {forwardPeople === null
                          ? 'Wczytuję osoby…'
                          : forwardPeople.length
                            ? 'Wybierz osobę…'
                            : 'Brak innych osób w firmie'}
                      </option>
                      {(forwardPeople ?? []).map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.role})
                        </option>
                      ))}
                    </select>
                    <Input
                      className="h-9 flex-1"
                      placeholder="Dopisek (opcjonalnie), np. sprawdź i dodaj do kosztów"
                      value={forwardNote}
                      maxLength={1000}
                      onChange={e => setForwardNote(e.target.value)}
                    />
                    <Button
                      size="sm"
                      disabled={!forwardTo || docAction === 'forward'}
                      onClick={() => sendForward(previewDoc)}
                    >
                      {docAction === 'forward' ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : null}
                      Przekaż
                    </Button>
                  </div>
                )}
              </div>
            )}
            {/* Księgowa prosi o wyjaśnienie: pytanie i odpowiedź klienta */}
            {previewDoc.record && previewDoc.status === 'to_clarify' && (
              <ClarifyAnswer
                documentId={previewDoc.record.id}
                note={previewDoc.statusNote ?? null}
                onAnswered={() => {
                  setPreviewDoc(d => (d ? { ...d, status: 'to_verify' } : d))
                  loadRecords()
                }}
              />
            )}
            {/* Informacje o dokumencie */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 p-4 bg-muted/50 rounded-lg flex-shrink-0 [&>*]:min-w-0 [overflow-wrap:anywhere]">
              <div>
                <p className="text-xs text-muted-foreground">Kategoria</p>
                <p className="font-medium">{getCategoryLabel(previewDoc.category)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Status</p>
                <div className="mt-1">{getStatusBadge(previewDoc.status)}</div>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Data dodania</p>
                <p className="font-medium flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {formatDate(previewDoc.created_at)}
                </p>
              </div>
              {previewDoc.record?.amount !== null && previewDoc.record?.amount !== undefined && (
                <div>
                  <p className="text-xs text-muted-foreground">Kwota</p>
                  <p className="font-medium">{money(previewDoc.record.amount, previewDoc.record.currency ?? 'UAH')}</p>
                </div>
              )}
              {previewDoc.record?.docDate && (
                <div>
                  <p className="text-xs text-muted-foreground">Data dokumentu</p>
                  <p className="font-medium">{formatDate(previewDoc.record.docDate)}</p>
                </div>
              )}
              {previewDoc.record?.counterparty && (
                <div>
                  <p className="text-xs text-muted-foreground">Kontrahent</p>
                  <p className="font-medium truncate">{previewDoc.record.counterparty}</p>
                </div>
              )}
              {previewDoc.record && (
                <div>
                  <p className="text-xs text-muted-foreground">Projekt</p>
                  <p className="font-medium truncate">{projectName(previewDoc.record.projectId) ?? '—'}</p>
                </div>
              )}
              {previewDoc.record && (
                <div>
                  <p className="text-xs text-muted-foreground">Płatność</p>
                  <p className="font-medium">
                    {previewDoc.record.payment
                      ? `Z wyciągu${previewDoc.record.payment.booking_date ? ` (${formatDate(previewDoc.record.payment.booking_date)})` : ''}`
                      : previewDoc.record.paymentMethod && previewDoc.record.paymentMethod in SPOT_METHOD_LABEL
                        ? `Zapłacono: ${SPOT_METHOD_LABEL[previewDoc.record.paymentMethod as SpotMethod]}`
                        : 'Brak'}
                  </p>
                </div>
              )}
              {previewDoc.record && (
                <div className="flex items-end">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const r = previewDoc.record!
                      closePreview()
                      setLinksDoc(r)
                    }}
                  >
                    <Link2 className="h-4 w-4 mr-1" />
                    Projekt i płatność
                  </Button>
                </div>
              )}
              {previewDoc.sender_phone && (
                <div>
                  <p className="text-xs text-muted-foreground">Nadawca</p>
                  <p className="font-medium flex items-center gap-1 min-w-0">
                    <Phone className="h-3 w-3 shrink-0" />
                    <span className="min-w-0 break-all">{previewDoc.sender_phone.replace(/^whatsapp:/i, '')}</span>
                  </p>
                </div>
              )}
            </div>

            {/* Treść wiadomości (jeśli istnieje) */}
            {previewDoc.message_body && (
              <div className="p-4 bg-green-50 border border-green-200 rounded-lg flex-shrink-0">
                <p className="text-xs text-green-700 mb-1 font-medium">
                  {previewDoc.source === 'whatsapp'
                    ? 'Treść wiadomości WhatsApp:'
                    : previewDoc.category === 'note'
                      ? 'Treść notatki:'
                      : 'Opis:'}
                </p>
                <p className="text-sm text-green-900 whitespace-pre-wrap">{previewDoc.message_body}</p>
              </div>
            )}

            {/* Kontrolki obrazu */}
            {previewDoc.file_url && (
              <div className="flex items-center justify-center gap-2 flex-shrink-0">
                <Button
                  aria-label="Pomniejsz"
                  variant="outline"
                  size="sm"
                  onClick={() => setImageZoom(Math.max(25, imageZoom - 25))}
                  disabled={imageZoom <= 25}
                >
                  <ZoomOut className="h-4 w-4" />
                </Button>
                <span className="text-sm text-muted-foreground min-w-[60px] text-center">{imageZoom}%</span>
                <Button
                  aria-label="Powiększ"
                  variant="outline"
                  size="sm"
                  onClick={() => setImageZoom(Math.min(200, imageZoom + 25))}
                  disabled={imageZoom >= 200}
                >
                  <ZoomIn className="h-4 w-4" />
                </Button>
                <Button
                  aria-label="Obróć"
                  variant="outline"
                  size="sm"
                  onClick={() => setImageRotation((imageRotation + 90) % 360)}
                >
                  <RotateCw className="h-4 w-4" />
                </Button>
                <Button variant="outline" size="sm" onClick={() => window.open(previewDoc.file_url, '_blank')}>
                  <ExternalLink className="h-4 w-4 mr-1" />
                  Otwórz
                </Button>
                {previewDoc.file_url.startsWith(FILES_ROUTE_PREFIX) &&
                  previewDoc.file_type !== 'pdf' &&
                  previewDoc.media_content_type !== 'application/pdf' && (
                    <Button
                      variant="outline"
                      size="sm"
                      asChild
                      title="Duże zdjęcia otwierają się jako lżejszy podgląd. Tu pobierzesz pełny plik."
                    >
                      <a href={originalFileUrl(previewDoc.file_url)}>
                        <Download className="h-4 w-4 mr-1" />
                        Pobierz oryginał
                      </a>
                    </Button>
                  )}
              </div>
            )}

            {/* Podgląd pliku (obraz lub PDF) */}
            {previewDoc.file_url ? (
              <div className="overflow-auto bg-muted/30 rounded-lg p-2 sm:p-4 min-h-[300px] flex">
                {previewDoc.file_type === 'pdf' || previewDoc.media_content_type === 'application/pdf' ? (
                  // PDF Preview
                  <div className="text-center m-auto">
                    <FileText className="h-20 w-20 mx-auto text-red-500 mb-4" />
                    <p className="text-lg font-medium mb-2">Dokument PDF</p>
                    <p className="text-sm text-muted-foreground mb-4">{previewDoc.file_name}</p>
                    <Button variant="default" onClick={() => window.open(previewDoc.file_url, '_blank')}>
                      <ExternalLink className="h-4 w-4 mr-2" />
                      Otwórz PDF
                    </Button>
                  </div>
                ) : !imageError ? (
                  // Image Preview
                  // Powiększenie zmienia szerokość obrazu (nie transform), więc cały obraz da się przewinąć w dół i na boki
                  <img
                    src={previewDoc.file_url}
                    alt={previewDoc.file_name}
                    className="m-auto h-auto max-w-none shrink-0 object-contain transition-[width] duration-200"
                    style={{
                      width: `${imageZoom}%`,
                      transform: imageRotation ? `rotate(${imageRotation}deg)` : undefined,
                    }}
                    onError={() => setImageError(true)}
                  />
                ) : (
                  // Error fallback with retry button
                  <div className="text-center m-auto">
                    <FileText className="h-16 w-16 mx-auto text-muted-foreground mb-4" />
                    <p className="text-muted-foreground mb-2">Nie można załadować podglądu</p>
                    <p className="text-sm text-muted-foreground mb-4 max-w-md">
                      Plik może być niedostępny albo uszkodzony. Spróbuj pobrać go ponownie.
                    </p>
                    <Button variant="default" onClick={() => setImageError(false)}>
                      <Download className="h-4 w-4 mr-2" />
                      Spróbuj ponownie
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center bg-muted/30 rounded-lg min-h-[300px]">
                <div className="text-center">
                  <FileText className="h-16 w-16 mx-auto text-muted-foreground mb-4" />
                  <p className="text-muted-foreground">Brak załącznika</p>
                </div>
              </div>
            )}

            {/* Dane wyekstrahowane (jeśli istnieją) */}
            {previewDoc.extracted_data && Object.keys(previewDoc.extracted_data).length > 0 && (
              <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg flex-shrink-0">
                <p className="text-xs text-blue-700 mb-2 font-medium">Wyekstrahowane dane:</p>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  {Object.entries(previewDoc.extracted_data).map(([key, value]) => (
                    <div key={key}>
                      <span className="text-blue-600">{key}:</span>{' '}
                      <span className="text-blue-900">{String(value)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {commentable(previewDoc) && (
              <RecordComments type="document" id={previewDoc.id} compact onChange={reloadDocComments} />
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
