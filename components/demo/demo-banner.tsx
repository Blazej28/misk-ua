'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, Loader2, LogIn, RotateCcw, Sparkles, Wand2, X } from 'lucide-react'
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
import { demoKindText, isDemoCompanyKind, isDemoKind } from '@/lib/demo/kinds'
import { useLanguage } from '@/components/language-provider'
import { writeActiveCompanyId } from '@/lib/active-company'
import { PersonalizeDemoDialog, personalizedKey } from '@/components/demo/personalize-dialog'
import { existingFeature, missingFeature } from '@/lib/demo/personalize'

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
    if (!companyId || !isDemoCompanyKind(kind)) return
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
          vat_rate: Number(p.vat) || 0,
          currency: DEMO_DATA[kind].ua ? 'UAH' : 'PLN',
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
            note: DEMO_DATA[kind].ua ? 'Початковий залишок (демо)' : 'Stan początkowy (demo)',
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

interface Personalized {
  features: string[]
  missing: string[]
  color: string | null
}

/** Po „Dopasuj demo”: co włączyliśmy i co napiszemy (z linkami), aż osoba zamknie podsumowanie. */
function PersonalizedSummary({ companyId }: { companyId: string }) {
  const [p, setP] = useState<Personalized | null>(null)
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(personalizedKey(companyId))
      setP(raw ? (JSON.parse(raw) as Personalized) : null)
    } catch {
      setP(null)
    }
  }, [companyId])
  if (!p) return null
  const close = () => {
    try {
      sessionStorage.removeItem(personalizedKey(companyId))
    } catch {
      /* nic */
    }
    setP(null)
  }
  const on = p.features.map(existingFeature).filter(f => !!f)
  const todo = p.missing.map(missingFeature).filter(f => !!f)
  return (
    <div className="relative w-full space-y-3 rounded-lg border border-primary/25 bg-background/70 p-3 pr-9">
      <button type="button" onClick={close} className="absolute right-2 top-2 rounded p-1 text-muted-foreground hover:text-foreground" aria-label="Zamknij">
        <X className="h-4 w-4" />
      </button>
      <p className="font-medium">
        Demo dopasowane do Ciebie{p.color ? ', z Twoją kolorystyką' : ''}.
      </p>
      {on.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Włączone w Twoim demo</p>
          <div className="flex flex-wrap gap-1.5">
            {on.map(f =>
              f!.href ? (
                <Link key={f!.id} href={f!.href} className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary hover:bg-primary/15">
                  <CheckCircle2 className="h-3 w-3" /> {f!.label}
                </Link>
              ) : (
                <span key={f!.id} className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs">
                  <CheckCircle2 className="h-3 w-3 text-primary" /> {f!.label}
                </span>
              ),
            )}
          </div>
        </div>
      )}
      {todo.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Napiszemy dla Ciebie (znajdziesz to też w menu po lewej)</p>
          <div className="flex flex-wrap gap-1.5">
            {todo.map(f => (
              <Link key={f!.id} href={`/dla-ciebie?f=${f!.id}`} className="inline-flex items-center gap-1 rounded-full border border-dashed border-primary/50 px-2.5 py-0.5 text-xs font-medium hover:border-primary">
                <Wand2 className="h-3 w-3 text-primary" /> {f!.label}
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/** Teksty paska demo MiSK Україна (uk, ru, en); pasek ma data-no-i18n. */
const BT = {
  uk: { client: 'клієнт', info: 'Дані вигадані, а e-mail, SMS і WhatsApp нічого не надсилають насправді. Клікайте сміливо.', reset: 'Почати спочатку', other: 'Інше демо', real: 'Створити справжній акаунт', q: 'Почати демо спочатку?', qd: 'Усе, що ви змінили в цій демо-компанії, зникне, і повернуться приклади даних. Інші демо у вашому акаунті залишаться без змін.', cancel: 'Скасувати', fail: 'Не вдалося оновити демо' },
  ru: { client: 'клиент', info: 'Данные вымышленные, а e-mail, SMS и WhatsApp ничего не отправляют по-настоящему. Кликайте смело.', reset: 'Начать сначала', other: 'Другое демо', real: 'Создать настоящий аккаунт', q: 'Начать демо сначала?', qd: 'Всё, что вы изменили в этой демо-компании, исчезнет, и вернутся примеры данных. Другие демо в вашем аккаунте останутся без изменений.', cancel: 'Отмена', fail: 'Не удалось обновить демо' },
  en: { client: 'client', info: 'The data is made up, and e-mails, SMS and WhatsApp messages are not really sent. Click around freely.', reset: 'Start over', other: 'Another demo', real: 'Create a real account', q: 'Start the demo over?', qd: 'Everything you changed in this demo company will disappear and the sample data will come back. Other demos on your account stay as they are.', cancel: 'Cancel', fail: 'Could not refresh the demo' },
}

/** Pasek nad treścią w firmie demo: co to jest, reset, inne demo, przejście na prawdziwe konto. */
export function DemoBanner() {
  const { lang: uiLang } = useLanguage()
  const lang = uiLang === 'ru' || uiLang === 'en' ? uiLang : 'uk'
  const t = BT[lang]
  const { activeCompany, currentUser, activeRole } = useApp()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [personalize, setPersonalize] = useState(false)
  const isDemo = !!activeCompany?.is_demo
  useDemoWarehouseSeed(isDemo ? activeCompany!.id : null, activeCompany?.demo_kind)
  // Demo otwarte z prawdziwego konta (np. protokolanta): powrót do niego jednym kliknięciem
  const [returnTo, setReturnTo] = useState<string | null>(null)
  useEffect(() => {
    if (!isDemo) return
    fetch('/api/demo/return', { cache: 'no-store' })
      .then(r => r.json())
      .then(j => setReturnTo(j.available ? j.name || '' : null))
      .catch(() => setReturnTo(null))
  }, [isDemo])
  if (!isDemo || !activeCompany) return null
  const kind = activeCompany.demo_kind
  // Firma-klient z demo biura rachunkowego (osoba jest tu księgową)
  const officeClient = activeRole === 'accountant'
  const kindTitle = isDemoKind(kind) ? demoKindText(kind, lang).title : 'Demo'
  const title = officeClient ? `${demoKindText('biuro', lang).title}, ${t.client}: ${activeCompany.name}` : kindTitle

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
      toast.error(j.error ?? t.fail)
      return
    }
    clearLocalWarehouse(activeCompany.id)
    if (currentUser) writeActiveCompanyId(currentUser.id, activeCompany.id)
    window.location.href = '/client'
  }

  const backToAccount = async () => {
    setBusy(true)
    const r = await fetch('/api/demo/return', { method: 'POST' }).catch(() => null)
    if (!r?.ok) {
      setBusy(false)
      toast.error('Не вдалося повернутися. Увійдіть у свій обліковий запис.')
      return
    }
    window.location.href = '/'
  }

  return (
    <div data-no-i18n className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm print:hidden">
      <Sparkles className="h-4 w-4 shrink-0 text-primary" />
      <p className="min-w-0 flex-1">
        <b>Demo: {title}.</b> {t.info}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => setConfirm(true)} disabled={busy}>
          {busy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="mr-1.5 h-3.5 w-3.5" />}
          {t.reset}
        </Button>
        <Button size="sm" variant="outline" asChild>
          <Link href="/demo">{t.other}</Link>
        </Button>
        {/* „Spersonalizuj demo” rozpoznaje potrzeby po polsku – w MiSK Україна schowane do czasu wersji ukraińskiej */}
        {returnTo !== null ? (
          <Button size="sm" onClick={backToAccount} disabled={busy} title={returnTo ? `Повернутися як ${returnTo}` : undefined}>
            <LogIn className="mr-1.5 h-3.5 w-3.5" />
            Повернутися до свого облікового запису
          </Button>
        ) : (
          <Button size="sm" asChild>
            <Link href="/register">{t.real}</Link>
          </Button>
        )}
      </div>
      <PersonalizedSummary companyId={activeCompany.id} />
      <PersonalizeDemoDialog open={personalize} onOpenChange={setPersonalize} companyId={activeCompany.id} userId={currentUser?.id} />
      <AlertDialog open={confirm} onOpenChange={o => !busy && setConfirm(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.q}</AlertDialogTitle>
            <AlertDialogDescription>
              {t.qd}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{t.cancel}</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={e => {
                e.preventDefault()
                reset()
              }}
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t.reset}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
