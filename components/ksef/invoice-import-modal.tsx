'use client'

import { useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Loader2 } from 'lucide-react'
import { KsefInvoiceMetadataResponse } from '@/lib/types'
import { toast } from 'sonner'

interface InvoiceImportModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImport: (invoices: any[]) => Promise<void>
  companyId?: string
}

export function InvoiceImportModal({
  open,
  onOpenChange,
  onImport,
  companyId,
}: InvoiceImportModalProps) {
  const [dateFrom, setDateFrom] = useState(() => {
    const date = new Date()
    date.setDate(date.getDate() - 30)
    return date.toISOString().split('T')[0]
  })
  const [dateTo, setDateTo] = useState(() => new Date().toISOString().split('T')[0])
  const [subjectType, setSubjectType] = useState('Both')
  const [loading, setLoading] = useState(false)
  const [fetching, setFetching] = useState(false)
  const [metadata, setMetadata] = useState<KsefInvoiceMetadataResponse | null>(null)
  const [selectedInvoices, setSelectedInvoices] = useState<Set<string>>(new Set())

  const handleFetchMetadata = async () => {
    setFetching(true)
    try {
      const response = await fetch('/api/ksef/invoices/metadata', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dateFrom,
          dateTo,
          subjectType,
          companyId,
        }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || data.message || 'Błąd pobierania faktur z KSeF')
      }

      if (data.message && (!data.invoices || data.invoices.length === 0)) {
        toast.warning(data.message)
        setMetadata({ invoices: [], totalCount: 0, pageCount: 0, currentPage: 1, pageSize: 50 })
        return
      }

      setMetadata(data as KsefInvoiceMetadataResponse)
      toast.success(`Znaleziono ${data.invoices.length} faktur`)
    } catch (error) {
      console.error('[v0] Fetch metadata error:', error)
      toast.error((error as any).message || 'Błąd pobierania faktur z KSeF')
    } finally {
      setFetching(false)
    }
  }

  const handleSelectAll = (checked: boolean) => {
    if (checked && metadata) {
      const newSelected = new Set(
        metadata.invoices
          .filter(inv => !inv.isAlreadyImported)
          .map(inv => inv.ksefNumber)
      )
      setSelectedInvoices(newSelected)
    } else {
      setSelectedInvoices(new Set())
    }
  }

  const handleSelectOne = (ksefNumber: string, checked: boolean) => {
    const newSelected = new Set(selectedInvoices)
    if (checked) {
      newSelected.add(ksefNumber)
    } else {
      newSelected.delete(ksefNumber)
    }
    setSelectedInvoices(newSelected)
  }

  const handleImport = async () => {
    if (selectedInvoices.size === 0) {
      toast.error('Wybierz co najmniej jedną fakturę')
      return
    }

    setLoading(true)
    try {
      // Pass full invoice objects, not just ksefNumbers
      const selectedFull = metadata!.invoices.filter(inv =>
        selectedInvoices.has(inv.ksefNumber) && !inv.isAlreadyImported
      )
      await onImport(selectedFull as any[])
      toast.success(`Zaimportowano ${selectedFull.length} faktur`)
      onOpenChange(false)
      setSelectedInvoices(new Set())
      setMetadata(null)
    } catch (error) {
      console.error('[v0] Import error:', error)
      toast.error('Błąd importu faktur')
    } finally {
      setLoading(false)
    }
  }

  const formatCurrency = (amount: number) => {
    return amount.toLocaleString('pl-PL', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  }

  const getSubjectTypeBadge = (subjectType: string) => {
    if (subjectType === 'Subject1') {
      return <Badge variant="outline" className="bg-green-50">Sprzedaż</Badge>
    }
    return <Badge variant="outline" className="bg-blue-50">Zakupy</Badge>
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] max-w-[95vw] sm:max-w-5xl max-h-[90vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <DialogTitle>Importuj faktury z KSeF</DialogTitle>
          <DialogDescription>
            Wybierz okres i typ faktur do importu z Krajowego Systemu e-Faktur
          </DialogDescription>
        </DialogHeader>

        <div className="min-w-0 space-y-6">
          {/* Filter Section */}
          <div className="space-y-4 rounded-lg border border-border p-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <label className="text-sm font-medium">Od</label>
                <Input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="mt-1"
                />
              </div>
              <div>
                <label className="text-sm font-medium">Do</label>
                <Input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="mt-1"
                />
              </div>
              <div>
                <label className="text-sm font-medium">Typ faktur</label>
                <Select value={subjectType} onValueChange={setSubjectType}>
                  <SelectTrigger className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Subject1">Sprzedaż</SelectItem>
                    <SelectItem value="Subject2">Zakupy</SelectItem>
                    <SelectItem value="Both">Oba</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <Button
              onClick={handleFetchMetadata}
              disabled={fetching}
              className="w-full"
            >
              {fetching && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {fetching ? 'Pobieranie...' : 'Pobierz z KSeF'}
            </Button>
          </div>

          {/* Results Section */}
          {metadata && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm text-muted-foreground">
                  Znaleziono <strong>{metadata.invoices.length}</strong> faktur
                  {metadata.invoices.some(inv => inv.isAlreadyImported) && (
                    <span className="ml-2">
                      ({metadata.invoices.filter(inv => inv.isAlreadyImported).length} już zaimportowanych)
                    </span>
                  )}
                </p>
                <label
                  htmlFor="ksef-import-select-all"
                  className="flex shrink-0 cursor-pointer select-none items-center gap-2 text-sm font-medium"
                >
                  Zaznacz wszystkie
                  <Checkbox
                    id="ksef-import-select-all"
                    checked={
                      selectedInvoices.size > 0 &&
                      selectedInvoices.size === metadata.invoices.filter(inv => !inv.isAlreadyImported).length
                    }
                    onCheckedChange={v => handleSelectAll(v === true)}
                    disabled={metadata.invoices.every(inv => inv.isAlreadyImported)}
                  />
                </label>
              </div>

              <div className="max-h-[50vh] overflow-y-auto overflow-x-hidden rounded-lg border border-border">
                <Table className="table-fixed">
                  <TableHeader className="sticky top-0">
                    <TableRow className="bg-muted/50">
                      <TableHead className="w-10"></TableHead>
                      <TableHead className="w-[26%]">Nr faktury</TableHead>
                      <TableHead className="w-28">Data</TableHead>
                      <TableHead>Sprzedawca</TableHead>
                      <TableHead className="w-32 text-right">Brutto</TableHead>
                      <TableHead className="w-24">Typ</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {metadata.invoices.map((invoice) => (
                      <TableRow
                        key={invoice.ksefNumber}
                        className={invoice.isAlreadyImported ? 'opacity-50' : ''}
                      >
                        <TableCell>
                          <Checkbox
                            checked={selectedInvoices.has(invoice.ksefNumber)}
                            onCheckedChange={(checked) =>
                              handleSelectOne(invoice.ksefNumber, checked as boolean)
                            }
                            disabled={invoice.isAlreadyImported}
                          />
                        </TableCell>
                        <TableCell className="truncate font-medium" title={invoice.invoiceNumber}>
                          {invoice.invoiceNumber}
                          {invoice.isAlreadyImported && (
                            <Badge variant="secondary" className="ml-2 text-xs">
                              Zaimportowana
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          {new Date(invoice.issueDate).toLocaleDateString('pl-PL')}
                        </TableCell>
                        <TableCell className="text-sm">
                          <div className="truncate" title={invoice.sellerName}>{invoice.sellerName}</div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right tabular-nums">
                          {formatCurrency(invoice.grossAmount)} zł
                        </TableCell>
                        <TableCell>{getSubjectTypeBadge(invoice.subject_type)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Anuluj
          </Button>
          <Button
            onClick={handleImport}
            disabled={loading || !metadata || selectedInvoices.size === 0}
          >
            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Importuj {selectedInvoices.size > 0 && `(${selectedInvoices.size})`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
