'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Loader2, RotateCcw, Sparkles, Wand2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { DEMO_DATA } from '@/lib/demo/data'
import { DEMO_INFO, isDemoKind } from '@/lib/demo/kinds'
import { writeActiveCompanyId } from '@/lib/active-company'
import { PersonalizeDemoDialog } from '@/components/demo/personalize-dialog'

const STORE_KEY = 'superksiegowa_data'
const seededKey = (companyId: string) => `demo-warehouse-seeded:${companyId}`

/** Usuwa z pamięci przeglądarki magazyn firmy demo (przed resetem, żeby po nim wczytał się od nowa). */
function clearLocalWarehouse(companyId: string) {
  try {
    localStorage.removeItem(seededKey(companyId))
    const raw = localStorage.getItem(STORE_KEY)
    if (!raw) return
    const data = JSON.parse(raw) as Record<string, { company_id?: string }[] | undefined>
    for (const k of ['products', 'warehouses', 'stockMovements']) {
      if (Array.isArray(data[k])) data[k] = data[k]!.filter(r => r?.company_id !== companyId)
    }
    localStorage.setItem(STORE_KEY, JSON.stringify(data))
  } catch {
    /* brak dostępu do pamięci przeglądarki */
  }
}

/**
 * Magazyn jest trzymany w przeglądarce, więc dla firmy demo wypełniamy go tutaj
 * (towary z danych demo i przyjęcie na stan), raz na firmę.
 */
function useDemoWarehouseSeed(companyId: string | null, kind: string | null | undefined) {
  const { addProduct, ensureDefaultWarehouse, addStockMovement, getCompanyProducts } = useDataStore()
  useEffect(() => {
    if (!companyId || !isDemoKind(kind)) return
    // Chwila zwłoki: najpierw magazyn musi się wczytać z pamięci przeglądarki
    const t = setTimeout(() => {
      try {
        if (localStorage.getItem(seededKey(companyId))) return
      } catch {
        return
      }
      if (getCompanyProducts(companyId).length > 0) return
      const wh = ensureDefaultWarehouse(companyId)
      for (const p of DEMO_DATA[kind].products.filter(p => p.kind === 'product')) {
        const prod = addProduct({
          company_id: companyId,
          name: p.name,
          type: 'product',
          unit: p.unit,
          net_price: p.price,
          vat_rate: Number(p.vat),
          currency: 'PLN',
          is_stock_tracked: true,
          stock_quantity: p.stock ?? 0,
          min_stock_quantity: p.minStock ?? 0,
          purchase_price: p.purchasePrice ?? 0,
          is_active: true,
        })
        if (p.stock) {
          addStockMovement({
            company_id: companyId,
            warehouse_id: wh.id,
            product_id: prod.id,
            source_document_type: 'manual',
            movement_type: 'in',
            quantity_change: p.stock,
            quantity_before: 0,
            quantity_after: p.stock,
            note: 'Stan początkowy (demo)',
            created_by: 'demo',
          })
        }
      }
      try {
        localStorage.setItem(seededKey(companyId), '1')
      } catch {
        /* nic */
      }
    }, 1500)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, kind])
}

/** Pasek nad treścią w firmie demo: co to jest, reset, inne demo, przejście na prawdziwe konto. */
export function DemoBanner() {
  const { activeCompany, currentUser } = useApp()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [personalize, setPersonalize] = useState(false)
  const isDemo = !!activeCompany?.is_demo
  useDemoWarehouseSeed(isDemo ? activeCompany!.id : null, activeCompany?.demo_kind)
  if (!isDemo || !activeCompany) return null
  const kind = activeCompany.demo_kind
  const title = isDemoKind(kind) ? DEMO_INFO[kind].title : 'Demo'

  const reset = async () => {
    setBusy(true)
    const r = await fetch('/api/demo/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company_id: activeCompany.id }),
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) {
      setBusy(false)
      setConfirm(false)
      toast.error(j.error ?? 'Nie udało się odświeżyć demo')
      return
    }
    clearLocalWarehouse(activeCompany.id)
    if (currentUser) writeActiveCompanyId(currentUser.id, activeCompany.id)
    window.location.href = '/client'
  }

  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm print:hidden">
      <Sparkles className="h-4 w-4 shrink-0 text-primary" />
      <p className="min-w-0 flex-1">
        <b>Demo: {title}.</b> Dane są fikcyjne, a e-maile, SMS-y i KSeF niczego nie wysyłają naprawdę. Klikaj śmiało.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => setConfirm(true)} disabled={busy}>
          {busy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="mr-1.5 h-3.5 w-3.5" />}
          Zacznij od nowa
        </Button>
        <Button size="sm" variant="outline" asChild>
          <Link href="/demo">Inne demo</Link>
        </Button>
        <Button size="sm" variant="outline" onClick={() => setPersonalize(true)} disabled={busy}>
          <Wand2 className="mr-1.5 h-3.5 w-3.5" />
          Spersonalizuj demo
        </Button>
        <Button size="sm" asChild>
          <Link href="/register">Załóż prawdziwe konto</Link>
        </Button>
      </div>
      <PersonalizeDemoDialog open={personalize} onOpenChange={setPersonalize} companyId={activeCompany.id} userId={currentUser?.id} />
      <AlertDialog open={confirm} onOpenChange={o => !busy && setConfirm(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Zacząć demo od nowa?</AlertDialogTitle>
            <AlertDialogDescription>
              Wszystko, co zmieniłeś w tej firmie demo, zniknie i wrócą przykładowe dane. Pozostałe dema na Twoim koncie zostają bez zmian.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Anuluj</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={e => {
                e.preventDefault()
                reset()
              }}
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Zacznij od nowa
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
