'use client'

import { useState } from 'react'
import {
  Sparkles,
  FileText,
  Building2,
  Calendar,
  CreditCard,
  Package,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ScrollArea } from '@/components/ui/scroll-area'
import type { AIDocumentAnalysis, AIDocumentClass } from '@/lib/types'
import { AI_DOCUMENT_CLASS_LABELS } from '@/lib/types'
import { toast } from 'sonner'

interface AIAnalysisModalProps {
  analysis: AIDocumentAnalysis
  imageUrl?: string
}

export function AIAnalysisModal({ analysis, imageUrl }: AIAnalysisModalProps) {
  const [showItems, setShowItems] = useState(true)

  const formatCurrency = (amount?: number | null, currency?: string) => {
    if (amount == null) return '-'
    return new Intl.NumberFormat('pl-PL', {
      style: 'currency',
      currency: currency || 'PLN',
    }).format(amount)
  }

  const formatDate = (dateStr?: string | null) => {
    if (!dateStr) return '-'
    try {
      return new Date(dateStr).toLocaleDateString('pl-PL')
    } catch {
      return dateStr
    }
  }

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text)
    toast.success('Skopiowano do schowka')
  }

  const data = analysis.extracted_data || {}
  const isInvoice = analysis.document_class === 'invoice'
  const isReceipt = analysis.document_class === 'receipt'

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-2">
          <Sparkles className="h-4 w-4" />
          Zobacz analizę AI
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-4xl max-h-[90vh]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            Analiza dokumentu AI
          </DialogTitle>
        </DialogHeader>

        <ScrollArea className="max-h-[70vh] pr-4">
          <div className="space-y-6">
            {/* Document Classification */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <FileText className="h-4 w-4" />
                    Klasyfikacja dokumentu
                  </span>
                  {analysis.confidence && (
                    <Badge variant={analysis.confidence > 0.8 ? 'default' : 'secondary'}>
                      {Math.round(analysis.confidence * 100)}% pewności
                    </Badge>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-center gap-4">
                  <Badge variant="outline" className="text-lg px-4 py-2">
                    {analysis.document_class 
                      ? AI_DOCUMENT_CLASS_LABELS[analysis.document_class]
                      : 'Nieznany'}
                  </Badge>
                  {data.classification_reasoning && (
                    <p className="text-sm text-muted-foreground">
                      {data.classification_reasoning}
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Image Preview */}
            {imageUrl && (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm">Podgląd dokumentu</CardTitle>
                </CardHeader>
                <CardContent>
                  <img 
                    src={imageUrl} 
                    alt="Dokument" 
                    className="max-h-64 rounded-lg border object-contain mx-auto"
                  />
                </CardContent>
              </Card>
            )}

            {/* Invoice/Receipt Details */}
            {(isInvoice || isReceipt) && (
              <>
                {/* Vendor/Store Info */}
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <Building2 className="h-4 w-4" />
                      {isInvoice ? 'Dane sprzedawcy' : 'Dane sklepu'}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <p className="text-xs text-muted-foreground">Nazwa</p>
                        <p className="font-medium flex items-center gap-2">
                          {data.vendor_name || data.store_name || '-'}
                          {(data.vendor_name || data.store_name) && (
                            <Button 
                              variant="ghost" 
                              size="icon" 
                              className="h-6 w-6"
                              onClick={() => copyToClipboard(data.vendor_name || data.store_name)}
                            >
                              <Copy className="h-3 w-3" />
                            </Button>
                          )}
                        </p>
                      </div>
                      {isInvoice && data.vendor_nip && (
                        <div>
                          <p className="text-xs text-muted-foreground">NIP</p>
                          <p className="font-medium flex items-center gap-2">
                            {data.vendor_nip}
                            <Button 
                              variant="ghost" 
                              size="icon" 
                              className="h-6 w-6"
                              onClick={() => copyToClipboard(data.vendor_nip)}
                            >
                              <Copy className="h-3 w-3" />
                            </Button>
                          </p>
                        </div>
                      )}
                      <div className="col-span-2">
                        <p className="text-xs text-muted-foreground">Adres</p>
                        <p>{data.vendor_address || data.store_address || '-'}</p>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Document Info */}
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <Calendar className="h-4 w-4" />
                      Dane dokumentu
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-3 gap-4">
                      <div>
                        <p className="text-xs text-muted-foreground">
                          {isInvoice ? 'Numer faktury' : 'Numer paragonu'}
                        </p>
                        <p className="font-medium">
                          {data.invoice_number || data.receipt_number || '-'}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Data wystawienia</p>
                        <p className="font-medium">
                          {formatDate(data.invoice_date || data.receipt_date)}
                        </p>
                      </div>
                      {isInvoice && data.due_date && (
                        <div>
                          <p className="text-xs text-muted-foreground">Termin płatności</p>
                          <p className="font-medium">{formatDate(data.due_date)}</p>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>

                {/* Amounts */}
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <CreditCard className="h-4 w-4" />
                      Kwoty
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-3 gap-4">
                      {isInvoice && (
                        <>
                          <div>
                            <p className="text-xs text-muted-foreground">Netto</p>
                            <p className="font-medium">
                              {formatCurrency(data.net_amount, data.currency)}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground">VAT</p>
                            <p className="font-medium">
                              {formatCurrency(data.vat_amount, data.currency)}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground">Brutto</p>
                            <p className="text-xl font-bold text-primary">
                              {formatCurrency(data.gross_amount, data.currency)}
                            </p>
                          </div>
                        </>
                      )}
                      {isReceipt && (
                        <div className="col-span-3">
                          <p className="text-xs text-muted-foreground">Suma</p>
                          <p className="text-xl font-bold text-primary">
                            {formatCurrency(data.total_amount, data.currency)}
                          </p>
                        </div>
                      )}
                    </div>
                    {data.payment_method && (
                      <div className="mt-4 pt-4 border-t">
                        <p className="text-xs text-muted-foreground">Forma płatności</p>
                        <p>{data.payment_method}</p>
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* Line Items */}
                {data.items && data.items.length > 0 && (
                  <Card>
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm flex items-center justify-between">
                        <span className="flex items-center gap-2">
                          <Package className="h-4 w-4" />
                          Pozycje ({data.items.length})
                        </span>
                        <Button 
                          variant="ghost" 
                          size="sm"
                          onClick={() => setShowItems(!showItems)}
                        >
                          {showItems ? (
                            <ChevronUp className="h-4 w-4" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          )}
                        </Button>
                      </CardTitle>
                    </CardHeader>
                    {showItems && (
                      <CardContent>
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Opis</TableHead>
                              <TableHead className="text-right">Ilość</TableHead>
                              <TableHead className="text-right">Cena jedn.</TableHead>
                              {isInvoice && <TableHead className="text-right">VAT</TableHead>}
                              <TableHead className="text-right">Kwota</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {data.items.map((item: any, index: number) => (
                              <TableRow key={index}>
                                <TableCell className="font-medium">
                                  {item.description}
                                </TableCell>
                                <TableCell className="text-right">
                                  {item.quantity || '-'} {item.unit || ''}
                                </TableCell>
                                <TableCell className="text-right">
                                  {formatCurrency(item.unit_price, data.currency)}
                                </TableCell>
                                {isInvoice && (
                                  <TableCell className="text-right">
                                    {item.vat_rate || '-'}
                                  </TableCell>
                                )}
                                <TableCell className="text-right font-medium">
                                  {formatCurrency(
                                    item.gross_amount || item.net_amount || item.amount, 
                                    data.currency
                                  )}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </CardContent>
                    )}
                  </Card>
                )}
              </>
            )}

            {/* Actions */}
            <div className="flex justify-end gap-2 pt-4 border-t">
              <Button variant="outline" size="sm">
                <Download className="h-4 w-4 mr-2" />
                Eksportuj dane
              </Button>
              <Button size="sm">
                <CheckCircle2 className="h-4 w-4 mr-2" />
                Zapisz jako dokument
              </Button>
            </div>
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  )
}

// Badge pokazujący typ rozpoznanego dokumentu
interface AIDocumentBadgeProps {
  documentClass: AIDocumentClass
  status: 'pending' | 'processing' | 'completed' | 'failed'
  confidence?: number
  onClick?: () => void
}

export function AIDocumentBadge({ 
  documentClass, 
  status, 
  confidence,
  onClick 
}: AIDocumentBadgeProps) {
  if (status === 'pending') {
    return (
      <Badge variant="outline" className="gap-1 text-muted-foreground">
        <Sparkles className="h-3 w-3" />
        Oczekuje na analizę
      </Badge>
    )
  }

  if (status === 'processing') {
    return (
      <Badge variant="outline" className="gap-1">
        <Loader2 className="h-3 w-3 animate-spin" />
        Analizowanie...
      </Badge>
    )
  }

  if (status === 'failed') {
    return (
      <Badge variant="destructive" className="gap-1">
        <AlertTriangle className="h-3 w-3" />
        Błąd analizy
      </Badge>
    )
  }

  return (
    <Badge 
      variant="secondary" 
      className="gap-1 cursor-pointer hover:bg-secondary/80"
      onClick={onClick}
    >
      <Sparkles className="h-3 w-3 text-primary" />
      {AI_DOCUMENT_CLASS_LABELS[documentClass]}
      {confidence && confidence > 0.9 && (
        <CheckCircle2 className="h-3 w-3 text-green-500" />
      )}
    </Badge>
  )
}

// Hook do uruchamiania analizy
export function useDocumentAnalysis() {
  const [analyzing, setAnalyzing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const analyze = async (messageId: string, imageUrl: string) => {
    setAnalyzing(true)
    setError(null)

    try {
      const response = await fetch('/api/ai-center/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          whatsapp_message_id: messageId,
          image_url: imageUrl,
        }),
      })

      const data = await response.json()

      if (!data.success) {
        throw new Error(data.error || 'Analysis failed')
      }

      return data.analysis
    } catch (err: any) {
      setError(err.message)
      throw err
    } finally {
      setAnalyzing(false)
    }
  }

  return { analyze, analyzing, error }
}
