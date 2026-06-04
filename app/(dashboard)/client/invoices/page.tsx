'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { 
  FileText, 
  Plus, 
  Search, 
  MoreHorizontal, 
  Eye, 
  Download,
  Filter,
  Building2,
  Copy,
  FileJson,
  DollarSign,
} from 'lucide-react'
import { formatDate, formatCurrency } from '@/lib/utils'
import { toast } from 'sonner'
import type { Invoice } from '@/lib/types'

export default function ClientInvoicesPage() {
  const { activeCompany } = useApp()
  const { getCompanyInvoices, getContractorById } = useDataStore()
  const [searchQuery, setSearchQuery] = useState('')
  const [filterStatus, setFilterStatus] = useState<string>('')
  const [filterPayment, setFilterPayment] = useState<string>('')
  const [filterDateFrom, setFilterDateFrom] = useState<string>('')
  const [filterDateTo, setFilterDateTo] = useState<string>('')

  if (!activeCompany) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="text-center">
          <Building2 className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
          <h2 className="text-xl font-semibold mb-2">Brak aktywnej firmy</h2>
          <p className="text-muted-foreground">Wybierz firme z gornego paska</p>
        </div>
      </div>
    )
  }

  // Get invoices for current company using store method
  const companyInvoices = getCompanyInvoices(activeCompany.id)
  
  // Helper to get contractor name
  const getContractorName = (invoice: Invoice): string => {
    if (invoice.contractor?.name) return invoice.contractor.name
    const contractor = getContractorById(invoice.contractor_id)
    return contractor?.name || 'Nieznany kontrahent'
  }
  
  // Filter by search query and filters - using correct field names
  const filteredInvoices = companyInvoices.filter(inv => {
    const contractorName = getContractorName(inv)
    const matchesSearch = 
      inv.invoice_number.toLowerCase().includes(searchQuery.toLowerCase()) ||
      contractorName.toLowerCase().includes(searchQuery.toLowerCase())
    
    const matchesStatus = !filterStatus || inv.status === filterStatus
    const matchesPayment = !filterPayment || inv.payment_status === filterPayment
    
    let matchesDate = true
    if (filterDateFrom || filterDateTo) {
      const invDate = new Date(inv.issue_date)
      if (filterDateFrom) {
        const fromDate = new Date(filterDateFrom)
        matchesDate = matchesDate && invDate >= fromDate
      }
      if (filterDateTo) {
        const toDate = new Date(filterDateTo)
        toDate.setHours(23, 59, 59, 999)
        matchesDate = matchesDate && invDate <= toDate
      }
    }
    
    return matchesSearch && matchesStatus && matchesPayment && matchesDate
  })

  // Calculate totals - using correct field name: gross_amount (not total_gross)
  const totalAmount = companyInvoices.reduce((sum, inv) => sum + inv.gross_amount, 0)
  const paidAmount = companyInvoices
    .filter(inv => inv.payment_status === 'paid')
    .reduce((sum, inv) => sum + inv.gross_amount, 0)
  const unpaidAmount = companyInvoices
    .filter(inv => inv.payment_status !== 'paid' && inv.status !== 'cancelled')
    .reduce((sum, inv) => sum + inv.gross_amount, 0)
  const overdueAmount = companyInvoices
    .filter(inv => inv.status === 'overdue')
    .reduce((sum, inv) => sum + inv.gross_amount, 0)

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'paid':
        return <Badge className="bg-green-100 text-green-700">Oplacona</Badge>
      case 'issued':
        return <Badge className="bg-blue-100 text-blue-700">Wystawiona</Badge>
      case 'sent':
        return <Badge className="bg-purple-100 text-purple-700">Wyslana</Badge>
      case 'overdue':
        return <Badge className="bg-red-100 text-red-700">Przeterminowana</Badge>
      case 'draft':
        return <Badge variant="outline">Szkic</Badge>
      case 'cancelled':
        return <Badge variant="destructive">Anulowana</Badge>
      default:
        return <Badge variant="outline">{status}</Badge>
    }
  }

  const getPaymentStatusBadge = (status?: string) => {
    switch (status) {
      case 'paid':
        return <Badge className="bg-emerald-100 text-emerald-800">Oplacona</Badge>
      case 'partially_paid':
        return <Badge className="bg-amber-100 text-amber-800">Czesc.oplacona</Badge>
      case 'overdue':
        return <Badge className="bg-red-100 text-red-800">Po terminie</Badge>
      case 'unpaid':
        return <Badge className="bg-gray-100 text-gray-800">Nieoplacona</Badge>
      default:
        return null
    }
  }

  const getKsefStatusBadge = (status?: string) => {
    switch (status) {
      case 'accepted':
        return <Badge className="bg-green-100 text-green-800">KSeF OK</Badge>
      case 'sent':
        return <Badge className="bg-blue-100 text-blue-800">Wyslana</Badge>
      case 'ready_to_send':
        return <Badge className="bg-amber-100 text-amber-800">Do wysyłki</Badge>
      case 'error':
        return <Badge className="bg-red-100 text-red-800">Blad KSeF</Badge>
      default:
        return null
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Moje faktury
          </h1>
          <p className="text-muted-foreground">
            Faktury firmy {activeCompany.name}
          </p>
        </div>
        
        <Button asChild>
          <Link href="/client/invoices?new=1">
            <Plus className="h-4 w-4 mr-2" />
            Wystaw fakturę
          </Link>
        </Button>
      </div>

      {/* Stats */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Wszystkie faktury</CardTitle>
            <FileText className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{companyInvoices.length}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Suma brutto</CardTitle>
            <FileText className="h-4 w-4 text-blue-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrency(totalAmount)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Oplacone</CardTitle>
            <FileText className="h-4 w-4 text-green-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrency(paidAmount)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Niezaplacone</CardTitle>
            <DollarSign className="h-4 w-4 text-red-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrency(unpaidAmount)}</div>
          </CardContent>
        </Card>
      </div>

      {/* Search & Filters */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col md:flex-row gap-4">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Szukaj faktur..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10"
                />
              </div>
            </div>
            
            {/* Filters */}
            <div className="flex flex-col md:flex-row gap-3 flex-wrap">
              <select 
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="px-3 py-2 rounded-md border bg-background text-sm"
              >
                <option value="">Wszystkie statusy</option>
                <option value="draft">Szkic</option>
                <option value="issued">Wystawiona</option>
                <option value="sent">Wysłana</option>
                <option value="paid">Opłacona</option>
                <option value="overdue">Przeterminowana</option>
                <option value="cancelled">Anulowana</option>
              </select>

              <select 
                value={filterPayment}
                onChange={(e) => setFilterPayment(e.target.value)}
                className="px-3 py-2 rounded-md border bg-background text-sm"
              >
                <option value="">Wszystkie płatności</option>
                <option value="paid">Opłacona</option>
                <option value="partially_paid">Część opłacona</option>
                <option value="unpaid">Nieopłacona</option>
                <option value="overdue">Po terminie</option>
              </select>

              <input 
                type="date"
                value={filterDateFrom}
                onChange={(e) => setFilterDateFrom(e.target.value)}
                className="px-3 py-2 rounded-md border bg-background text-sm"
                placeholder="Od"
              />

              <input 
                type="date"
                value={filterDateTo}
                onChange={(e) => setFilterDateTo(e.target.value)}
                className="px-3 py-2 rounded-md border bg-background text-sm"
                placeholder="Do"
              />

              {(filterStatus || filterPayment || filterDateFrom || filterDateTo) && (
                <Button 
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setFilterStatus('')
                    setFilterPayment('')
                    setFilterDateFrom('')
                    setFilterDateTo('')
                  }}
                >
                  Wyczyść filtry
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Invoices Table */}
      <Card>
        <CardContent className="pt-6">
          {filteredInvoices.length === 0 ? (
            <div className="text-center py-12">
              <FileText className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
              <h3 className="text-lg font-medium mb-2">Brak faktur</h3>
              <p className="text-muted-foreground mb-4">
                Nie znaleziono faktur dla tej firmy
              </p>
              <Button asChild>
                <Link href="/client/invoices?new=1">
                  <Plus className="h-4 w-4 mr-2" />
                  Wystaw pierwszą fakturę
                </Link>
              </Button>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Numer</TableHead>
                  <TableHead>Kontrahent</TableHead>
                  <TableHead>Data wystawienia</TableHead>
                  <TableHead>Termin platnosci</TableHead>
                  <TableHead className="text-right">Kwota brutto</TableHead>
                  <TableHead>Status dokumentu</TableHead>
                  <TableHead>Status platnosci</TableHead>
                  <TableHead>KSeF</TableHead>
                  <TableHead className="text-right">Akcje</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredInvoices.map((invoice) => (
                  <TableRow key={invoice.id}>
                    <TableCell className="font-medium">{invoice.invoice_number}</TableCell>
                    <TableCell>{getContractorName(invoice)}</TableCell>
                    <TableCell>{formatDate(invoice.issue_date)}</TableCell>
                    <TableCell>{formatDate(invoice.due_date)}</TableCell>
                    <TableCell className="text-right font-medium">
                      {formatCurrency(invoice.gross_amount)}
                    </TableCell>
                    <TableCell>{getStatusBadge(invoice.status)}</TableCell>
                    <TableCell>
                      {getPaymentStatusBadge(invoice.payment_status)}
                    </TableCell>
                    <TableCell>
                      {getKsefStatusBadge(invoice.ksef_status)}
                    </TableCell>
                    <TableCell className="text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48">
                          <DropdownMenuItem asChild>
                            <Link href={`/invoices/${invoice.id}`}>
                              <Eye className="h-4 w-4 mr-2" />
                              Podglad
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem>
                            <Download className="h-4 w-4 mr-2" />
                            Pobierz PDF
                          </DropdownMenuItem>
                          <DropdownMenuItem>
                            <FileJson className="h-4 w-4 mr-2" />
                            Pobierz XML
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => {
                            navigator.clipboard.writeText(invoice.id)
                            toast.success('ID skopiowane')
                          }}>
                            <Copy className="h-4 w-4 mr-2" />
                            Duplikuj
                          </DropdownMenuItem>
                          {invoice.payment_status !== 'paid' && (
                            <DropdownMenuItem>
                              <DollarSign className="h-4 w-4 mr-2" />
                              Dodaj platnosc
                            </DropdownMenuItem>
                          )}
                          {invoice.status !== 'paid' && invoice.status !== 'cancelled' && (
                            <DropdownMenuItem>
                              <FileText className="h-4 w-4 mr-2" />
                              Oznacz jako zaplacona
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
