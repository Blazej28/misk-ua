'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Plus, Trash2, Save, Download, Send, DollarSign } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { useApp } from '@/lib/context'
import { InvoicingModeNotice } from '@/components/company/invoicing-mode-notice'
import { toast } from 'sonner'

export default function NewInvoicePage() {
  const router = useRouter()
  const { activeCompany } = useApp()
  
  const [invoiceType, setInvoiceType] = useState('vat')
  const [invoiceNumber, setInvoiceNumber] = useState('')
  const [issueDate, setIssueDate] = useState(new Date().toISOString().split('T')[0])
  const [saleDate, setSaleDate] = useState(new Date().toISOString().split('T')[0])
  const [dueDate, setDueDate] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('transfer')
  const [currency, setCurrency] = useState('PLN')
  const [language, setLanguage] = useState('pl')
  
  // Buyer data
  const [buyerName, setBuyerName] = useState('')
  const [buyerNip, setBuyerNip] = useState('')
  const [buyerAddress, setBuyerAddress] = useState('')
  const [buyerEmail, setBuyerEmail] = useState('')
  const [buyerPhone, setBuyerPhone] = useState('')
  
  // Invoice items
  const [items, setItems] = useState([
    { name: '', quantity: '1', unit: 'szt.', netPrice: '', vatRate: '23' }
  ])
  
  // Additional notes
  const [notes, setNotes] = useState('')
  const [orderNumber, setOrderNumber] = useState('')
  
  const addItem = () => {
    setItems([...items, { name: '', quantity: '1', unit: 'szt.', netPrice: '', vatRate: '23' }])
  }
  
  const removeItem = (index: number) => {
    setItems(items.filter((_, i) => i !== index))
  }
  
  const updateItem = (index: number, field: string, value: string) => {
    const newItems = [...items]
    newItems[index] = { ...newItems[index], [field]: value }
    setItems(newItems)
  }
  
  // Calculate totals
  const calculateTotals = () => {
    let netTotal = 0
    let vatTotal = 0
    
    items.forEach(item => {
      const qty = parseFloat(item.quantity) || 0
      const price = parseFloat(item.netPrice) || 0
      const vat = parseFloat(item.vatRate) || 0
      
      const itemNet = qty * price
      netTotal += itemNet
      vatTotal += (itemNet * vat) / 100
    })
    
    return {
      netTotal: netTotal.toFixed(2),
      vatTotal: vatTotal.toFixed(2),
      grossTotal: (netTotal + vatTotal).toFixed(2)
    }
  }
  
  const totals = calculateTotals()
  
  const handleSave = (asDraft = true) => {
    if (!activeCompany) {
      toast.error('Brak aktywnej firmy')
      return
    }
    
    if (!buyerName || !invoiceNumber) {
      toast.error('Uzupełnij wymagane pola')
      return
    }
    
    if (items.filter(i => i.name).length === 0) {
      toast.error('Dodaj co najmniej jedną pozycję')
      return
    }
    
    toast.success(asDraft ? 'Faktura zapisana jako robocza' : 'Faktura została wysłana')
    // TODO: API call to save invoice
    setTimeout(() => router.push('/invoices'), 1000)
  }
  
  if (!activeCompany) {
    return (
      <div className="p-6">
        <div className="text-center text-muted-foreground">
          Wybierz firmę aby utworzyć fakturę
        </div>
      </div>
    )
  }
  
  return (
    <div className="space-y-6">
      <InvoicingModeNotice companyId={activeCompany.id} />
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="sm" onClick={() => router.back()}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <h1 className="text-3xl font-bold">Nowa faktura</h1>
        </div>
        
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => router.back()}>
            Anuluj
          </Button>
          <Button variant="outline" onClick={() => handleSave(true)}>
            <Save className="h-4 w-4 mr-2" />
            Zapisz jako roboczą
          </Button>
          <Button className="bg-blue-600 hover:bg-blue-700">
            <Download className="h-4 w-4 mr-2" />
            Zapisz i pobierz PDF
          </Button>
          <Button className="bg-green-600 hover:bg-green-700">
            <Send className="h-4 w-4 mr-2" />
            Wyślij do KSeF
          </Button>
        </div>
      </div>
      
      <div className="grid grid-cols-3 gap-6">
        {/* Main form */}
        <div className="col-span-2 space-y-6">
          {/* Invoice basics */}
          <Card>
            <CardHeader>
              <CardTitle>Dane podstawowe</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Typ dokumentu</Label>
                  <Select value={invoiceType} onValueChange={setInvoiceType}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="vat">Faktura VAT</SelectItem>
                      <SelectItem value="no-vat">Faktura bez VAT</SelectItem>
                      <SelectItem value="mpp">Faktura MPP</SelectItem>
                      <SelectItem value="advance">Zaliczkowa</SelectItem>
                      <SelectItem value="final">Końcowa</SelectItem>
                      <SelectItem value="correction">Korekta</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="inv-number">Numer faktury *</Label>
                  <Input
                    id="inv-number"
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                    placeholder="np. FV/01/2026"
                  />
                </div>
              </div>
              
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <Label htmlFor="issue-date">Data wystawienia</Label>
                  <Input id="issue-date" type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="sale-date">Data sprzedaży</Label>
                  <Input id="sale-date" type="date" value={saleDate} onChange={(e) => setSaleDate(e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="due-date">Termin płatności</Label>
                  <Input id="due-date" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                </div>
              </div>
              
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <Label>Metoda płatności</Label>
                  <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="transfer">Przelew</SelectItem>
                      <SelectItem value="cash">Gotówka</SelectItem>
                      <SelectItem value="card">Karta</SelectItem>
                      <SelectItem value="blik">BLIK</SelectItem>
                      <SelectItem value="online">Online</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Waluta</Label>
                  <Select value={currency} onValueChange={setCurrency}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PLN">PLN</SelectItem>
                      <SelectItem value="EUR">EUR</SelectItem>
                      <SelectItem value="USD">USD</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Język</Label>
                  <Select value={language} onValueChange={setLanguage}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pl">Polski</SelectItem>
                      <SelectItem value="en">English</SelectItem>
                      <SelectItem value="de">Deutsch</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardContent>
          </Card>
          
          {/* Seller data */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between">
                Sprzedawca
                <Badge variant="outline">Wypełnione z profilu firmy</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="p-4 bg-gray-50 rounded space-y-3 text-sm">
                <div>
                  <span className="font-medium">{activeCompany.name}</span>
                </div>
                <div>
                  NIP: <span className="font-mono">{activeCompany.nip}</span>
                </div>
                <div>
                  Adres: {activeCompany.address || 'Nie uzupełniony'}
                </div>
              </div>
            </CardContent>
          </Card>
          
          {/* Buyer data */}
          <Card>
            <CardHeader>
              <CardTitle>Nabywca *</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="buyer-name">Nazwa firmy *</Label>
                <Input
                  id="buyer-name"
                  value={buyerName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  placeholder="np. Acme Corporation"
                />
              </div>
              
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="buyer-nip">NIP</Label>
                  <Input
                    id="buyer-nip"
                    value={buyerNip}
                    onChange={(e) => setBuyerNip(e.target.value)}
                    placeholder="np. 1234567890"
                  />
                </div>
              </div>
              
              <div>
                <Label htmlFor="buyer-address">Adres</Label>
                <Input
                  id="buyer-address"
                  value={buyerAddress}
                  onChange={(e) => setBuyerAddress(e.target.value)}
                  placeholder="ul. Główna 1, 00-000 Warszawa"
                />
              </div>
              
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="buyer-email">Email</Label>
                  <Input
                    id="buyer-email"
                    type="email"
                    value={buyerEmail}
                    onChange={(e) => setBuyerEmail(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="buyer-phone">Telefon</Label>
                  <Input
                    id="buyer-phone"
                    value={buyerPhone}
                    onChange={(e) => setBuyerPhone(e.target.value)}
                  />
                </div>
              </div>
            </CardContent>
          </Card>
          
          {/* Invoice items */}
          <Card>
            <CardHeader>
              <CardTitle>Pozycje faktury *</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nazwa/Usługa</TableHead>
                      <TableHead>Ilość</TableHead>
                      <TableHead>Jedn.</TableHead>
                      <TableHead>Cena netto</TableHead>
                      <TableHead>VAT %</TableHead>
                      <TableHead>Wartość netto</TableHead>
                      <TableHead>Akcje</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((item, index) => (
                      <TableRow key={index}>
                        <TableCell>
                          <Input
                            value={item.name}
                            onChange={(e) => updateItem(index, 'name', e.target.value)}
                            placeholder="Nazwa"
                            className="h-8"
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            value={item.quantity}
                            onChange={(e) => updateItem(index, 'quantity', e.target.value)}
                            className="h-8 w-20"
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            value={item.unit}
                            onChange={(e) => updateItem(index, 'unit', e.target.value)}
                            className="h-8 w-16"
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            value={item.netPrice}
                            onChange={(e) => updateItem(index, 'netPrice', e.target.value)}
                            className="h-8 w-24"
                          />
                        </TableCell>
                        <TableCell>
                          <Select value={item.vatRate} onValueChange={(v) => updateItem(index, 'vatRate', v)}>
                            <SelectTrigger className="h-8 w-20">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="0">0%</SelectItem>
                              <SelectItem value="5">5%</SelectItem>
                              <SelectItem value="8">8%</SelectItem>
                              <SelectItem value="23">23%</SelectItem>
                            </SelectContent>
                          </Select>
                        </TableCell>
                        <TableCell className="text-right font-mono text-sm">
                          {((parseFloat(item.quantity) || 0) * (parseFloat(item.netPrice) || 0)).toFixed(2)} zł
                        </TableCell>
                        <TableCell>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => removeItem(index)}
                            className="h-8 w-8 p-0"
                          >
                            <Trash2 className="h-4 w-4 text-red-500" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              
              <Button variant="outline" onClick={addItem} className="w-full">
                <Plus className="h-4 w-4 mr-2" />
                Dodaj pozycję
              </Button>
              
              {/* Summary */}
              <div className="border-t pt-4 space-y-2">
                <div className="flex justify-end gap-8 text-sm">
                  <div>
                    <span className="text-muted-foreground">Razem netto:</span>
                    <span className="ml-2 font-mono font-bold">{totals.netTotal} zł</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">VAT:</span>
                    <span className="ml-2 font-mono font-bold">{totals.vatTotal} zł</span>
                  </div>
                  <div className="text-lg">
                    <span className="text-muted-foreground">Do zapłaty:</span>
                    <span className="ml-2 font-mono font-bold">{totals.grossTotal} zł</span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
          
          {/* Notes */}
          <Card>
            <CardHeader>
              <CardTitle>Dodatkowe informacje</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="order-number">Numer zamówienia</Label>
                <Input
                  id="order-number"
                  value={orderNumber}
                  onChange={(e) => setOrderNumber(e.target.value)}
                />
              </div>
              
              <div>
                <Label htmlFor="notes">Uwagi</Label>
                <Textarea
                  id="notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Dodatkowe informacje..."
                  rows={4}
                />
              </div>
            </CardContent>
          </Card>
        </div>
        
        {/* Sidebar summary */}
        <div className="col-span-1">
          <Card className="sticky top-6">
            <CardHeader>
              <CardTitle>Podsumowanie</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Typ:</span>
                  <Badge variant="outline" className="capitalize">
                    {invoiceType === 'vat' ? 'VAT' : invoiceType}
                  </Badge>
                </div>
                
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Pozycji:</span>
                  <span className="font-medium">{items.filter(i => i.name).length}</span>
                </div>
                
                <div className="border-t pt-3 space-y-2">
                  <div className="flex justify-between">
                    <span>Netto:</span>
                    <span className="font-mono">{totals.netTotal} zł</span>
                  </div>
                  <div className="flex justify-between">
                    <span>VAT:</span>
                    <span className="font-mono">{totals.vatTotal} zł</span>
                  </div>
                  <div className="flex justify-between text-lg font-bold border-t pt-2">
                    <span>Razem:</span>
                    <span className="font-mono">{totals.grossTotal} zł</span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
