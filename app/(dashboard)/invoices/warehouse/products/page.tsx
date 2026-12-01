'use client'

import { useState, useMemo } from 'react'
import Link from 'next/link'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { AlertCircle, Plus, Search, Edit, Trash2, Eye, Loader2, CheckCircle2 } from 'lucide-react'
import type { Product } from '@/lib/types'
import { PRODUCT_TYPE_LABELS } from '@/lib/types'
import { toast } from 'sonner'
import { formatCurrency } from '@/lib/utils'
import { InfoTip } from '@/components/personal/info-tip'

export default function ProductsPage() {
  const { activeCompany, currentUser } = useApp()
  const { getCompanyProducts, addProduct, updateProduct, deleteProduct } = useDataStore()
  const [isAddOpen, setIsAddOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [filterType, setFilterType] = useState<'all' | 'product' | 'service'>('all')
  const [filterStatus, setFilterStatus] = useState<'all' | 'active' | 'inactive'>('all')
  const [filterStock, setFilterStock] = useState<'all' | 'tracked' | 'untracked'>('all')
  const [form, setForm] = useState<Omit<Product, 'id' | 'created_at' | 'updated_at'>>({
    company_id: activeCompany?.id || '',
    name: '',
    description: '',
    type: 'service',
    unit: 'szt.',
    net_price: 0,
    vat_rate: 23,
    currency: 'PLN',
    sku: '',
    ean: '',
    gtu_code: '',
    pkwiu_code: '',
    is_stock_tracked: false,
    stock_quantity: 0,
    min_stock_quantity: 0,
    purchase_price: 0,
    is_active: true,
  })

  const products = getCompanyProducts(activeCompany?.id || '')

  // Filtered products
  const filtered = useMemo(() => {
    return products.filter(p => {
      const matchSearch = !searchTerm || 
        p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        p.sku?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        p.ean?.toLowerCase().includes(searchTerm.toLowerCase())

      const matchType = filterType === 'all' || p.type === filterType
      const matchStatus = filterStatus === 'all' || 
        (filterStatus === 'active' ? p.is_active : !p.is_active)
      const matchStock = filterStock === 'all' || 
        (filterStock === 'tracked' ? p.is_stock_tracked : !p.is_stock_tracked)

      return matchSearch && matchType && matchStatus && matchStock
    })
  }, [products, searchTerm, filterType, filterStatus, filterStock])

  const handleSave = () => {
    if (!form.name.trim()) {
      toast.error('Podaj nazwę produktu/usługi')
      return
    }
    if (form.net_price <= 0) {
      toast.error('Cena netto musi być większa od 0')
      return
    }

    if (editingId) {
      updateProduct(editingId, form)
      toast.success('Produkt zaktualizowany')
    } else {
      addProduct(form)
      toast.success('Produkt dodany')
    }
    resetForm()
    setIsAddOpen(false)
  }

  const resetForm = () => {
    setForm({
      company_id: activeCompany?.id || '',
      name: '',
      description: '',
      type: 'service',
      unit: 'szt.',
      net_price: 0,
      vat_rate: 23,
      currency: 'PLN',
      sku: '',
      ean: '',
      gtu_code: '',
      pkwiu_code: '',
      is_stock_tracked: false,
      stock_quantity: 0,
      min_stock_quantity: 0,
      purchase_price: 0,
      is_active: true,
    })
    setEditingId(null)
  }

  const handleEdit = (product: Product) => {
    const { id, created_at, updated_at, ...formData } = product
    setForm(formData)
    setEditingId(id)
    setIsAddOpen(true)
  }

  if (!activeCompany) {
    return (
      <div className="flex items-center justify-center h-96">
        <p className="text-muted-foreground">Wybierz firmę</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Towary magazynowe
           <InfoTip icon="help" label="Co tu widać?">Towary, których stany liczy Magazyn. Usługi i ceny do ofert i faktur są w{' '}
            <Link href="/invoices/price-list" className="text-primary hover:underline">
              Cenniku usług i produktów
            </Link>
            .</InfoTip></h1>
        </div>
        <Button onClick={() => {
          resetForm()
          setIsAddOpen(true)
        }}>
          <Plus className="h-4 w-4 mr-2" />
          Dodaj produkt/usługę
        </Button>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-4">
        <div className="flex gap-2">
          <div className="flex-1">
            <Input
              placeholder="Szukaj po nazwie, SKU, EAN..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          <Select value={filterType} onValueChange={(v: any) => setFilterType(v)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Wszystkie</SelectItem>
              <SelectItem value="product">Produkty</SelectItem>
              <SelectItem value="service">Usługi</SelectItem>
            </SelectContent>
          </Select>

          <Select value={filterStatus} onValueChange={(v: any) => setFilterStatus(v)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Wszystkie statusy</SelectItem>
              <SelectItem value="active">Aktywne</SelectItem>
              <SelectItem value="inactive">Nieaktywne</SelectItem>
            </SelectContent>
          </Select>

          <Select value={filterStock} onValueChange={(v: any) => setFilterStock(v)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Wszystkie</SelectItem>
              <SelectItem value="tracked">Ze śledzeniem magazynu</SelectItem>
              <SelectItem value="untracked">Bez śledzenia</SelectItem>
            </SelectContent>
          </Select>

          {(searchTerm || filterType !== 'all' || filterStatus !== 'all' || filterStock !== 'all') && (
            <Button 
              variant="outline" 
              onClick={() => {
                setSearchTerm('')
                setFilterType('all')
                setFilterStatus('all')
                setFilterStock('all')
              }}
            >
              Wyczyść
            </Button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="border rounded-lg overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nazwa</TableHead>
              <TableHead>Typ</TableHead>
              <TableHead className="text-right">Cena netto</TableHead>
              <TableHead className="text-right">VAT</TableHead>
              <TableHead className="text-right">Cena brutto</TableHead>
              <TableHead>J.m.</TableHead>
              <TableHead>SKU</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Akcje</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                  Brak produktów/usług
                </TableCell>
              </TableRow>
            ) : (
              filtered.map(product => {
                const vat = product.net_price * (product.vat_rate / 100)
                const gross = product.net_price + vat
                return (
                  <TableRow key={product.id}>
                    <TableCell className="font-medium">{product.name}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">
                        {PRODUCT_TYPE_LABELS[product.type]}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">{formatCurrency(product.net_price)}</TableCell>
                    <TableCell className="text-right">{product.vat_rate}%</TableCell>
                    <TableCell className="text-right font-medium">{formatCurrency(gross)}</TableCell>
                    <TableCell className="text-sm">{product.unit}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{product.sku || '-'}</TableCell>
                    <TableCell>
                      {product.is_active ? (
                        <Badge className="bg-emerald-100 text-emerald-800">Aktywny</Badge>
                      ) : (
                        <Badge className="bg-gray-100 text-gray-800">Nieaktywny</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex gap-2 justify-end">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleEdit(product)}
                        >
                          <Edit className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => {
                            deleteProduct(product.id)
                            toast.success('Produkt usunięty')
                          }}
                        >
                          <Trash2 className="h-4 w-4 text-red-500" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>

      {/* Add/Edit Dialog */}
      <Dialog open={isAddOpen} onOpenChange={(open) => {
        if (!open) resetForm()
        setIsAddOpen(open)
      }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingId ? 'Edytuj produkt/usługę' : 'Dodaj nowy produkt/usługę'}
            </DialogTitle>
            <DialogDescription>
              Uzupełnij szczegóły produktu lub usługi
            </DialogDescription>
          </DialogHeader>

          <Tabs defaultValue="basic" className="w-full">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="basic">Dane podstawowe</TabsTrigger>
              <TabsTrigger value="advanced">Zaawansowane</TabsTrigger>
            </TabsList>

            <TabsContent value="basic" className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Typ *</Label>
                  <Select value={form.type} onValueChange={(v: any) => setForm(p => ({ ...p, type: v }))}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="product">Produkt</SelectItem>
                      <SelectItem value="service">Usługa</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>Status</Label>
                  <div className="flex items-center gap-2 pt-2">
                    <Checkbox 
                      checked={form.is_active}
                      onCheckedChange={(checked) => setForm(p => ({ ...p, is_active: !!checked }))}
                    />
                    <span className="text-sm">{form.is_active ? 'Aktywny' : 'Nieaktywny'}</span>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <Label>Nazwa *</Label>
                <Input 
                  placeholder="np. Konsultacja prawna"
                  value={form.name}
                  onChange={(e) => setForm(p => ({ ...p, name: e.target.value }))}
                />
              </div>

              <div className="space-y-2">
                <Label>Opis</Label>
                <Textarea 
                  placeholder="Dodatkowy opis produktu/usługi"
                  value={form.description || ''}
                  onChange={(e) => setForm(p => ({ ...p, description: e.target.value }))}
                  rows={3}
                />
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label>Cena netto *</Label>
                  <Input 
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    value={form.net_price || ''}
                    onChange={(e) => setForm(p => ({ ...p, net_price: parseFloat(e.target.value) || 0 }))}
                  />
                </div>

                <div className="space-y-2">
                  <Label>VAT %</Label>
                  <Select value={form.vat_rate.toString()} onValueChange={(v) => setForm(p => ({ ...p, vat_rate: parseFloat(v) }))}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="23">23%</SelectItem>
                      <SelectItem value="8">8%</SelectItem>
                      <SelectItem value="5">5%</SelectItem>
                      <SelectItem value="0">0%</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>J.m. *</Label>
                  <Input 
                    placeholder="szt., h, m, itp."
                    value={form.unit}
                    onChange={(e) => setForm(p => ({ ...p, unit: e.target.value }))}
                  />
                </div>
              </div>
            </TabsContent>

            <TabsContent value="advanced" className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>SKU</Label>
                  <Input 
                    placeholder="Kod SKU"
                    value={form.sku || ''}
                    onChange={(e) => setForm(p => ({ ...p, sku: e.target.value }))}
                  />
                </div>

                <div className="space-y-2">
                  <Label>EAN</Label>
                  <Input 
                    placeholder="Kod EAN"
                    value={form.ean || ''}
                    onChange={(e) => setForm(p => ({ ...p, ean: e.target.value }))}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>GTU Code</Label>
                  <Input 
                    placeholder="GTU_01 - GTU_13"
                    value={form.gtu_code || ''}
                    onChange={(e) => setForm(p => ({ ...p, gtu_code: e.target.value }))}
                  />
                </div>

                <div className="space-y-2">
                  <Label>PKWiU Code</Label>
                  <Input 
                    placeholder="Kod PKWiU"
                    value={form.pkwiu_code || ''}
                    onChange={(e) => setForm(p => ({ ...p, pkwiu_code: e.target.value }))}
                  />
                </div>
              </div>

              <div className="space-y-4">
                <div className="flex items-center gap-2">
                  <Checkbox 
                    checked={form.is_stock_tracked}
                    onCheckedChange={(checked) => setForm(p => ({ ...p, is_stock_tracked: !!checked }))}
                  />
                  <span className="text-sm">Śledzić stan magazynu</span>
                </div>

                {form.is_stock_tracked && (
                  <div className="grid grid-cols-3 gap-4 pl-6 border-l-2 border-muted">
                    <div className="space-y-2">
                      <Label>Ilość w magazynie</Label>
                      <Input 
                        type="number"
                        min="0"
                        value={form.stock_quantity || 0}
                        onChange={(e) => setForm(p => ({ ...p, stock_quantity: parseInt(e.target.value) || 0 }))}
                      />
                    </div>

                    <div className="space-y-2">
                      <Label>Min. ilość</Label>
                      <Input 
                        type="number"
                        min="0"
                        value={form.min_stock_quantity || 0}
                        onChange={(e) => setForm(p => ({ ...p, min_stock_quantity: parseInt(e.target.value) || 0 }))}
                      />
                    </div>

                    <div className="space-y-2">
                      <Label>Cena zakupu</Label>
                      <Input 
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={form.purchase_price || ''}
                        onChange={(e) => setForm(p => ({ ...p, purchase_price: parseFloat(e.target.value) || 0 }))}
                      />
                    </div>
                  </div>
                )}
              </div>
            </TabsContent>
          </Tabs>

          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={handleSave}>
              {editingId ? 'Zaktualizuj' : 'Dodaj'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
