'use client'

import { APP_LOCALE } from '@/lib/country'
import { useState } from 'react'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Copy, Download, Loader2 } from 'lucide-react'
import { KsefImportedInvoice } from '@/lib/types'
import { toast } from 'sonner'
import { currencyLabel, isForeignCurrency, plnNote } from '@/lib/ksef/fx-display'

interface InvoiceDetailPanelProps {
  invoice: KsefImportedInvoice | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onUpdate: (id: string, updates: Partial<KsefImportedInvoice>) => Promise<void>
}

export function InvoiceDetailPanel({ invoice, open, onOpenChange, onUpdate }: InvoiceDetailPanelProps) {
  const [notes, setNotes] = useState(invoice?.notes || '')
  const [status, setStatus] = useState(invoice?.status || 'imported')
  const [saving, setSaving] = useState(false)

  // Update local state when invoice changes
  if (invoice && (notes !== invoice.notes || status !== invoice.status)) {
    setNotes(invoice.notes || '')
    setStatus(invoice.status)
  }

  const handleSaveNotes = async () => {
    if (!invoice) return
    setSaving(true)
    try {
      await onUpdate(invoice.id, { notes })
      toast.success('Notatka zapisana')
    } catch (error) {
      console.error('Save notes error:', error)
      toast.error('Błąd zapisu notatki')
    } finally {
      setSaving(false)
    }
  }

  const handleStatusChange = async (newStatus: string) => {
    if (!invoice) return
    setStatus(newStatus as typeof status)
    setSaving(true)
    try {
      await onUpdate(invoice.id, { status: newStatus as any })
      toast.success('Status zaktualizowany')
    } catch (error) {
      console.error('Update status error:', error)
      toast.error('Błąd aktualizacji statusu')
      setStatus(invoice.status)
    } finally {
      setSaving(false)
    }
  }

  const handleCopyKsefNumber = () => {
    if (invoice?.ksef_number) {
      navigator.clipboard.writeText(invoice.ksef_number)
      toast.success('Skopiowano numer KSeF')
    }
  }

  const formatCurrency = (amount: number) => {
    return Number(amount ?? 0).toLocaleString(APP_LOCALE, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  }

  const formatDate = (date: string | undefined) => {
    if (!date) return '-'
    return new Date(date).toLocaleDateString(APP_LOCALE)
  }

  if (!invoice) return null

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-xl overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <span>{invoice.invoice_number}</span>
            <Button variant="ghost" size="sm" onClick={handleCopyKsefNumber} title="Skopiuj numer KSeF">
              <Copy className="h-4 w-4" />
            </Button>
          </SheetTitle>
          <p className="text-sm text-muted-foreground">KSeF: {invoice.ksef_number}</p>
        </SheetHeader>

        <div className="space-y-6 py-6">
          {/* Amounts Section */}
          <div className="space-y-3">
            <h3 className="font-semibold">Kwoty</h3>
            <div className="grid grid-cols-3 gap-4">
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">Netto</p>
                <p className="text-lg font-semibold">
                  {formatCurrency(invoice.net_amount)} {currencyLabel(invoice.currency)}
                </p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">VAT</p>
                <p className="text-lg font-semibold">
                  {formatCurrency(invoice.vat_amount)} {currencyLabel(invoice.currency)}
                </p>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                <p className="text-xs text-muted-foreground">Razem</p>
                <p className="text-lg font-bold">
                  {formatCurrency(invoice.gross_amount)} {currencyLabel(invoice.currency)}
                </p>
                {isForeignCurrency(invoice) && <p className="text-xs text-muted-foreground">{plnNote(invoice)}</p>}
              </div>
            </div>
          </div>

          {/* Seller & Buyer Section */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <h3 className="font-semibold text-sm">Sprzedawca</h3>
              <div className="space-y-1 text-sm">
                <p className="font-medium">{invoice.seller_name}</p>
                <p className="text-muted-foreground">{invoice.seller_nip}</p>
              </div>
            </div>
            <div className="space-y-2">
              <h3 className="font-semibold text-sm">Nabywca</h3>
              <div className="space-y-1 text-sm">
                <p className="font-medium">{invoice.buyer_name}</p>
                <p className="text-muted-foreground">{invoice.buyer_identifier_value || '-'}</p>
              </div>
            </div>
          </div>

          {/* Dates Section */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Data wystawienia</p>
              <p className="text-sm">{formatDate(invoice.issue_date)}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Data w KSeF</p>
              <p className="text-sm">{formatDate(invoice.invoicing_date)}</p>
            </div>
          </div>

          {/* Metadata Section */}
          <div className="space-y-2">
            <h3 className="font-semibold text-sm">Informacje</h3>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-lg border border-border p-2">
                <p className="text-xs text-muted-foreground">Typ faktury</p>
                <p className="font-medium">{invoice.invoice_type || '-'}</p>
              </div>
              <div className="rounded-lg border border-border p-2">
                <p className="text-xs text-muted-foreground">Waluta</p>
                <p className="font-medium">{invoice.currency}</p>
              </div>
              {invoice.form_code && (
                <div className="rounded-lg border border-border p-2">
                  <p className="text-xs text-muted-foreground">Kod formularza</p>
                  <p className="font-medium">{invoice.form_code}</p>
                </div>
              )}
            </div>
          </div>

          {/* Status Section */}
          <div className="space-y-2">
            <label className="text-sm font-medium">Status</label>
            <Select value={status} onValueChange={handleStatusChange} disabled={saving}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="imported">Zaimportowana</SelectItem>
                <SelectItem value="processed">Przetworzona</SelectItem>
                <SelectItem value="exported">Wyeksportowana</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Notes Section */}
          <div className="space-y-2">
            <label className="text-sm font-medium">Notatki</label>
            <Textarea
              placeholder="Dodaj notatki do tej faktury..."
              value={notes}
              onChange={e => setNotes(e.target.value)}
              className="min-h-24 resize-none"
            />
            <Button
              size="sm"
              variant="outline"
              onClick={handleSaveNotes}
              disabled={saving || notes === (invoice.notes || '')}
              className="w-full"
            >
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Zapisz notatki
            </Button>
          </div>

          {/* Actions Section */}
          <div className="space-y-2">
            <Button variant="outline" className="w-full">
              <Download className="mr-2 h-4 w-4" />
              Pobierz XML
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
