'use client'

import type { Product } from './types'

/**
 * Waliduje dane produktu przed zapisem
 */
export function validateProduct(product: Omit<Product, 'id' | 'created_at' | 'updated_at'>): {
  valid: boolean
  errors: string[]
} {
  const errors: string[] = []

  if (!product.name?.trim()) {
    errors.push('Nazwa produktu jest wymagana')
  }

  if (!product.company_id) {
    errors.push('Produkt musi być przypisany do firmy')
  }

  if (product.net_price <= 0) {
    errors.push('Cena netto musi być większa od 0')
  }

  if (product.vat_rate < 0 || product.vat_rate > 100) {
    errors.push('Stawka VAT musi być między 0 a 100')
  }

  if (product.is_stock_tracked && product.min_stock_quantity > product.stock_quantity) {
    errors.push('Minimalna ilość nie może być większa od bieżącej ilości')
  }

  if (product.sku && product.sku.length > 50) {
    errors.push('SKU nie może przekraczać 50 znaków')
  }

  if (product.ean && !/^\d{8,14}$/.test(product.ean)) {
    errors.push('EAN musi zawierać 8-14 cyfr')
  }

  return {
    valid: errors.length === 0,
    errors,
  }
}

/**
 * Oblicza VAT i cenę brutto dla produktu
 */
export function calculateProductPrices(netPrice: number, vatRate: number): {
  net: number
  vat: number
  gross: number
} {
  const vat = netPrice * (vatRate / 100)
  return {
    net: netPrice,
    vat: Math.round(vat * 100) / 100,
    gross: Math.round((netPrice + vat) * 100) / 100,
  }
}

/**
 * Filtruje produkty po nazwie, SKU lub EAN
 */
export function searchProducts(products: Product[], searchTerm: string): Product[] {
  if (!searchTerm) return products

  const term = searchTerm.toLowerCase()
  return products.filter(p =>
    p.name.toLowerCase().includes(term) ||
    p.sku?.toLowerCase().includes(term) ||
    p.ean?.toLowerCase().includes(term) ||
    p.description?.toLowerCase().includes(term)
  )
}

/**
 * Filtruje produkty po typie
 */
export function filterProductsByType(products: Product[], type: 'product' | 'service' | 'all'): Product[] {
  if (type === 'all') return products
  return products.filter(p => p.type === type)
}

/**
 * Filtruje produkty po statusie aktywności
 */
export function filterProductsByStatus(products: Product[], active: 'all' | 'active' | 'inactive'): Product[] {
  if (active === 'all') return products
  const isActive = active === 'active'
  return products.filter(p => p.is_active === isActive)
}

/**
 * Filtruje produkty ze śledzeniem magazynu
 */
export function filterProductsByStock(products: Product[], tracked: 'all' | 'tracked' | 'untracked'): Product[] {
  if (tracked === 'all') return products
  const isTracked = tracked === 'tracked'
  return products.filter(p => p.is_stock_tracked === isTracked)
}

/**
 * Sprawdza czy produkt jest poniżej minimalnej ilości w magazynie
 */
export function isStockLow(product: Product): boolean {
  if (!product.is_stock_tracked) return false
  return product.stock_quantity <= product.min_stock_quantity
}

/**
 * Grupuje produkty po typie
 */
export function groupProductsByType(products: Product[]): Record<string, Product[]> {
  return products.reduce((acc, product) => {
    if (!acc[product.type]) {
      acc[product.type] = []
    }
    acc[product.type].push(product)
    return acc
  }, {} as Record<string, Product[]>)
}

/**
 * Sortuje produkty po nazwie
 */
export function sortProductsByName(products: Product[], desc = false): Product[] {
  return [...products].sort((a, b) => {
    const comparison = a.name.localeCompare(b.name)
    return desc ? -comparison : comparison
  })
}

/**
 * Sortuje produkty po cenie
 */
export function sortProductsByPrice(products: Product[], desc = false): Product[] {
  return [...products].sort((a, b) => {
    const comparison = a.net_price - b.net_price
    return desc ? -comparison : comparison
  })
}

/**
 * Oblicza marżę zysku dla produktu
 */
export function calculateMargin(netPrice: number, purchasePrice: number): number {
  if (purchasePrice === 0 || purchasePrice >= netPrice) return 0
  return Math.round(((netPrice - purchasePrice) / netPrice) * 100)
}

/**
 * Formatuje słownie typ produktu
 */
export function getProductTypeLabel(type: string): string {
  const labels: Record<string, string> = {
    product: 'Produkt',
    service: 'Usługa',
  }
  return labels[type] || type
}
