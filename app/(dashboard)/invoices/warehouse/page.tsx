'use client'

import { useState, useMemo } from 'react'
import Link from 'next/link'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { AlertCircle, Plus, Package, TrendingDown, History } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { toast } from 'sonner'

export default function WarehousePage() {
  const { activeCompany, currentUser } = useApp()
  const { 
    getCompanyProducts, 
    getDefaultWarehouse, 
    ensureDefaultWarehouse,
    getWarehouseProductStock,
    addStockMovement,
    getCompanyStockMovements,
  } = useDataStore()
  
  
  const [isAddMovementOpen, setIsAddMovementOpen] = useState(false)
  const [selectedProduct, setSelectedProduct] = useState<string>('')
  const [movementType, setMovementType] = useState<'in' | 'out' | 'correction'>('in')
  const [quantity, setQuantity] = useState('')
  const [note, setNote] = useState('')

  if (!activeCompany) {
    return <div>Wybierz firmę</div>
  }

  // Ensure warehouse exists
  const warehouse = ensureDefaultWarehouse(activeCompany.id)
  const products = getCompanyProducts(activeCompany.id).filter(p => p.is_stock_tracked)
  const stockMovements = getCompanyStockMovements(activeCompany.id)

  // Calculate stock for each product
  const productStocks = useMemo(() => {
    return products.map(product => {
      const currentStock = getWarehouseProductStock(warehouse.id, product.id)
      const isLow = currentStock < product.min_stock_quantity
      const movements = stockMovements.filter(m => m.product_id === product.id).slice(-3)
      
      return {
        product,
        currentStock,
        isLow,
        movements,
      }
    })
  }, [products, warehouse.id, getWarehouseProductStock, stockMovements])

  const handleAddMovement = () => {
    if (!selectedProduct || !quantity) {
      toast.error('Wypełnij wymagane pola')
      return
    }

    const qty = parseFloat(quantity)
    if (qty <= 0) {
      toast.error('Ilość musi być większa od 0')
      return
    }

    const product = products.find(p => p.id === selectedProduct)
    if (!product) return

    const currentStock = getWarehouseProductStock(warehouse.id, selectedProduct)
    const quantityChange = movementType === 'out' ? -qty : qty
    const newStock = currentStock + quantityChange

    if (newStock < 0) {
      toast.error(`Niedozwolone: stok musi być >= 0. Current: ${currentStock}`)
      return
    }

    addStockMovement({
      company_id: activeCompany.id,
      warehouse_id: warehouse.id,
      product_id: selectedProduct,
      source_document_type: 'manual',
      movement_type: movementType,
      quantity_change: quantityChange,
      quantity_before: currentStock,
      quantity_after: newStock,
      note: note || undefined,
      created_by: currentUser.id,
    })

    toast.success(`Dodano ruch magazynowy: ${product.name}`)
    setQuantity('')
    setNote('')
    setSelectedProduct('')
    setMovementType('in')
    setIsAddMovementOpen(false)
  }

  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold flex items-center gap-2">
            <Package className="h-8 w-8 text-blue-600" />
            Magazyn
          </h1>
          <p className="text-muted-foreground mt-1">
            Zarządzaj stanem magazynu dla: <span className="font-semibold">{warehouse.name}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
        <Button size="lg" variant="outline" asChild>
          <Link href="/invoices/warehouse/products">Towary magazynowe</Link>
        </Button>
        <Dialog open={isAddMovementOpen} onOpenChange={setIsAddMovementOpen}>
          <DialogTrigger asChild>
            <Button size="lg">
              <Plus className="h-4 w-4 mr-2" />
              Dodaj ruch
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Dodaj ruch magazynowy</DialogTitle>
              <DialogDescription>
                Ręczne przyjęcie, wydanie lub korektę stanu
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <Label>Produkt *</Label>
                <Select value={selectedProduct} onValueChange={setSelectedProduct}>
                  <SelectTrigger>
                    <SelectValue placeholder="Wybierz produkt" />
                  </SelectTrigger>
                  <SelectContent>
                    {products.map(p => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name} (Aktualnie: {getWarehouseProductStock(warehouse.id, p.id)} {p.unit})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Typ ruchu *</Label>
                <Select value={movementType} onValueChange={(v) => setMovementType(v as any)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="in">Przyjęcie (IN)</SelectItem>
                    <SelectItem value="out">Wydanie (OUT)</SelectItem>
                    <SelectItem value="correction">Korekta</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Ilość *</Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                />
              </div>
              <div>
                <Label>Notatka</Label>
                <Textarea
                  placeholder="Powód ruchu..."
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={3}
                />
              </div>
              <Button onClick={handleAddMovement} className="w-full">Zatwierdź</Button>
            </div>
          </DialogContent>
        </Dialog>
        </div>
      </div>

      {/* Products with low stock warning */}
      {productStocks.some(ps => ps.isLow) && (
        <Alert className="border-amber-500 bg-amber-50">
          <AlertCircle className="h-4 w-4 text-amber-600" />
          <AlertDescription className="text-amber-800">
            {productStocks.filter(ps => ps.isLow).length} produktów ma stan poniżej minimum
          </AlertDescription>
        </Alert>
      )}

      {/* Stock Summary Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {productStocks.map(ps => (
          <Card key={ps.product.id} className={ps.isLow ? 'border-amber-500 bg-amber-50/50' : ''}>
            <CardHeader>
              <div className="flex items-start justify-between">
                <div>
                  <CardTitle className="text-base">{ps.product.name}</CardTitle>
                  <CardDescription>{ps.product.sku}</CardDescription>
                </div>
                {ps.isLow && (
                  <Badge variant="destructive" className="ml-2">
                    <TrendingDown className="h-3 w-3 mr-1" />
                    Niski stan
                  </Badge>
                )}
              </div>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {/* Current stock */}
                <div className="flex justify-between items-center p-2 bg-blue-50 rounded">
                  <span className="text-sm font-medium">Aktualny stan:</span>
                  <span className="text-lg font-bold text-blue-700">
                    {ps.currentStock} {ps.product.unit}
                  </span>
                </div>
                
                {/* Minimum stock */}
                <div className="flex justify-between items-center">
                  <span className="text-sm text-muted-foreground">Minimum:</span>
                  <span className="font-medium">{ps.product.min_stock_quantity} {ps.product.unit}</span>
                </div>

                {/* Net price */}
                <div className="flex justify-between items-center">
                  <span className="text-sm text-muted-foreground">Cena netto:</span>
                  <span className="font-medium">{ps.product.net_price} PLN</span>
                </div>

                {/* Stock value */}
                <div className="flex justify-between items-center p-2 bg-gray-100 rounded">
                  <span className="text-sm font-medium">Wartość stoku:</span>
                  <span className="font-bold">
                    {(ps.currentStock * ps.product.net_price).toFixed(2)} PLN
                  </span>
                </div>

                {/* Recent movements */}
                {ps.movements.length > 0 && (
                  <div className="mt-4 pt-4 border-t">
                    <p className="text-xs font-semibold text-muted-foreground mb-2 flex items-center">
                      <History className="h-3 w-3 mr-1" />
                      Ostatnie ruchy
                    </p>
                    <div className="space-y-1">
                      {ps.movements.map(m => (
                        <div key={m.id} className="text-xs text-muted-foreground flex justify-between">
                          <span>
                            {m.movement_type === 'in' ? '📥' : m.movement_type === 'out' ? '📤' : '⚙️'} 
                            {' '}{m.movement_type}: {Math.abs(m.quantity_change)} {ps.product.unit}
                          </span>
                          <span className="font-mono">{m.quantity_after} {ps.product.unit}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* History */}
      {stockMovements.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Historia ruchów magazynowych</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {stockMovements.slice().reverse().map(movement => {
                const product = products.find(p => p.id === movement.product_id)
                return (
                  <div key={movement.id} className="flex items-center justify-between p-3 bg-muted/50 rounded">
                    <div className="flex-1">
                      <p className="font-medium text-sm">{product?.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {movement.movement_type === 'in' ? 'Przyjęcie' : movement.movement_type === 'out' ? 'Wydanie' : 'Korekta'}
                        {movement.note && ` - ${movement.note}`}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className={`font-bold text-sm ${movement.quantity_change > 0 ? 'text-green-600' : 'text-red-600'}`}>
                        {movement.quantity_change > 0 ? '+' : ''}{movement.quantity_change} {product?.unit}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Stan: {movement.quantity_after} {product?.unit}
                      </p>
                    </div>
                  </div>
                )
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {products.length === 0 && (
        <Card>
          <CardContent className="py-12 text-center">
            <Package className="h-12 w-12 text-muted-foreground mx-auto mb-4 opacity-50" />
            <p className="text-muted-foreground">
              Brak produktów ze śledzeniem magazynu.<br />
              Dodaj je w „Towary magazynowe” (przycisk u góry), zaznaczając śledzenie magazynu.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
