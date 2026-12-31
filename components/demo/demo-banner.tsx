'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  LayoutGrid,
  Loader2,
  LogIn,
  PhoneCall,
  RotateCcw,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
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
import { HOME_CURRENCY } from '@/lib/country'
import { writeActiveCompanyId } from '@/lib/active-company'
import { writeViewMode } from '@/lib/view-mode'
import { PersonalizeDemoDialog } from '@/components/demo/personalize-dialog'
import { DemoContactDialog, useDemoContactPrompt } from '@/components/demo/demo-contact-dialog'
import { forgetPersonalized, readPersonalized, type PersonalizedNote } from '@/lib/demo/personalized-note'
import { TestPanelButtons } from '@/components/nimda/test-panels'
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
          currency: HOME_CURRENCY,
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
            note: 'Початковий залишок (демо)',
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

/** Po „Dopasuj demo”: co włączyliśmy i co napiszemy (z linkami), aż osoba zamknie podsumowanie. */
function PersonalizedSummary({ companyId }: { companyId: string }) {
  const [p, setP] = useState<PersonalizedNote | null>(null)
  useEffect(() => {
    setP(readPersonalized(companyId))
  }, [companyId])
  if (!p) return null
  const close = () => {
    forgetPersonalized(companyId)
    setP(null)
  }
  const on = p.features.map(existingFeature).filter(f => !!f)
  const todo = p.missing.map(missingFeature).filter(f => !!f)
  return (
    <div className="relative w-full space-y-3 rounded-lg border border-primary/25 bg-background/70 p-3 pr-9">
      <button
        type="button"
        onClick={close}
        className="absolute right-2 top-2 rounded p-1 text-muted-foreground hover:text-foreground"
        aria-label="Zamknij"
      >
        <X className="h-4 w-4" />
      </button>
      <p className="font-medium">Demo dopasowane do Ciebie{p.color ? ', z Twoją kolorystyką' : ''}.</p>
      {on.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Włączone w Twoim demo</p>
          <div className="flex flex-wrap gap-1.5">
            {on.map(f =>
              f!.href ? (
                <Link
                  key={f!.id}
                  href={f!.href}
                  className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary hover:bg-primary/15"
                >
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
          <p className="text-xs font-medium text-muted-foreground">
            Napiszemy dla Ciebie (znajdziesz to też w menu po lewej)
          </p>
          <div className="flex flex-wrap gap-1.5">
            {todo.map(f => (
              <Link
                key={f!.id}
                href={`/dla-ciebie?f=${f!.id}`}
                className="inline-flex items-center gap-1 rounded-full border border-dashed border-primary/50 px-2.5 py-0.5 text-xs font-medium hover:border-primary"
              >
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
  uk: {
    accountantTitle: 'панель вашого бухгалтера, клієнт',
    accountantInfo: 'Так вашу компанію бачить бухгалтер у MiSK: документи, податки, строки й повідомлення від вас.',
    backToCompany: 'Повернутися до вигляду компанії',
    more: 'Більше',
    showAccountant: 'Вигляд бухгалтера',
    showAccountantHint: 'Подивіться, як вашу компанію бачить бухгалтер у MiSK',
    call: 'Замовити дзвінок',
    backAs: 'Повернутися як',
    backAdmin: 'Повернутися до панелі адміністратора',
    backOwn: 'Повернутися до свого акаунта',
    errAccountant: 'Не вдалося відкрити панель бухгалтера',
    errCompany: 'Не вдалося повернутися до вигляду компанії',
    errBack: 'Не вдалося повернутися. Увійдіть у свій акаунт.',
    client: 'клієнт',
    info: 'Дані вигадані, і жодне повідомлення насправді не надсилається. Клікайте сміливо.',
    reset: 'Почати спочатку',
    other: 'Інше демо',
    real: 'Створити акаунт',
    q: 'Почати демо спочатку?',
    qd: 'Усе, що ви змінили в цій демо-компанії, зникне, і повернуться приклади даних. Інші демо у вашому акаунті залишаться без змін.',
    cancel: 'Скасувати',
    fail: 'Не вдалося оновити демо',
  },
  ru: {
    accountantTitle: 'панель вашего бухгалтера, клиент',
    accountantInfo: 'Так вашу компанию видит бухгалтер в MiSK: документы, налоги, сроки и сообщения от вас.',
    backToCompany: 'Вернуться к виду компании',
    more: 'Ещё',
    showAccountant: 'Вид бухгалтера',
    showAccountantHint: 'Посмотрите, как вашу компанию видит бухгалтер в MiSK',
    call: 'Заказать звонок',
    backAs: 'Вернуться как',
    backAdmin: 'Вернуться в панель администратора',
    backOwn: 'Вернуться в свой аккаунт',
    errAccountant: 'Не удалось открыть панель бухгалтера',
    errCompany: 'Не удалось вернуться к виду компании',
    errBack: 'Не удалось вернуться. Войдите в свой аккаунт.',
    client: 'клиент',
    info: 'Данные вымышленные, а e-mail, SMS и WhatsApp ничего не отправляют по-настоящему. Кликайте смело.',
    reset: 'Начать сначала',
    other: 'Другое демо',
    real: 'Создать настоящий аккаунт',
    q: 'Начать демо сначала?',
    qd: 'Всё, что вы изменили в этой демо-компании, исчезнет, и вернутся примеры данных. Другие демо в вашем аккаунте останутся без изменений.',
    cancel: 'Отмена',
    fail: 'Не удалось обновить демо',
  },
  en: {
    accountantTitle: 'your accountant’s panel, client',
    accountantInfo:
      'This is how an accountant sees your company in MiSK: documents, taxes, deadlines and your messages.',
    backToCompany: 'Back to the company view',
    more: 'More',
    showAccountant: 'Accountant’s view',
    showAccountantHint: 'See how an accountant sees your company in MiSK',
    call: 'Request a call',
    backAs: 'Go back as',
    backAdmin: 'Back to the admin panel',
    backOwn: 'Back to my account',
    errAccountant: 'Could not open the accountant’s panel',
    errCompany: 'Could not go back to the company view',
    errBack: 'Could not go back. Please log in to your account.',
    client: 'client',
    info: 'The data is made up, and e-mails, SMS and WhatsApp messages are not really sent. Click around freely.',
    reset: 'Start over',
    other: 'Another demo',
    real: 'Create a real account',
    q: 'Start the demo over?',
    qd: 'Everything you changed in this demo company will disappear and the sample data will come back. Other demos on your account stay as they are.',
    cancel: 'Cancel',
    fail: 'Could not refresh the demo',
  },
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
  // Demo otwarte z konta superadmina („Testowa księgowa” / „Testowa firma”): powrót do /nimda i szybkie przełączanie
  const [fromSuperAdmin, setFromSuperAdmin] = useState(false)
  useEffect(() => {
    if (!isDemo) return
    fetch('/api/demo/return', { cache: 'no-store' })
      .then(r => r.json())
      .then(j => {
        setReturnTo(j.available ? j.name || '' : null)
        setFromSuperAdmin(j.available === true && j.superAdmin === true)
      })
      .catch(() => setReturnTo(null))
  }, [isDemo])
  // „Pokaż panel mojej księgowej”: czy teraz oglądamy firmę oczami księgowej (sesja właściciela czeka)
  const [ownerView, setOwnerView] = useState(false)
  useEffect(() => {
    if (!isDemo) return
    fetch('/api/demo/ksiegowa', { cache: 'no-store' })
      .then(r => r.json())
      .then(j => setOwnerView(j.active === true))
      .catch(() => setOwnerView(false))
  }, [isDemo])
  // „Porozmawiajmy o Twojej firmie”: samo po kilku minutach oglądania demo i zawsze pod przyciskiem „Poproś o telefon”
  const contact = useDemoContactPrompt(isDemo && !ownerView && !currentUser?.preview_by ? currentUser?.id : undefined)
  if (!isDemo || !activeCompany) return null
  const kind = activeCompany.demo_kind
  // Firma-klient z demo biura rachunkowego (osoba jest tu księgową)
  const officeClient = activeRole === 'accountant'
  // Podgląd „Panel mojej księgowej” z demo firmy (inne konto demo z rolą „Księgowa” w tej firmie)
  const accountantView = officeClient && ownerView
  // Przycisk tylko dla właściciela firmy demo (nie w demo biura rachunkowego)
  const canShowAccountant = !officeClient && activeRole === 'company_owner' && isDemoCompanyKind(kind)
  const kindTitle = isDemoKind(kind) ? demoKindText(kind, lang).title : 'Demo'
  const title = accountantView
    ? `${t.accountantTitle}: ${activeCompany.name}`
    : officeClient
      ? `${demoKindText('biuro', lang).title}, ${t.client}: ${activeCompany.name}`
      : kindTitle

  const showAccountant = async () => {
    setBusy(true)
    const r = await fetch('/api/demo/ksiegowa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company_id: activeCompany.id }),
    }).catch(() => null)
    const j = r ? await r.json().catch(() => ({})) : {}
    if (!r?.ok || !j.userId) {
      setBusy(false)
      toast.error(j.error ?? t.errAccountant)
      return
    }
    writeActiveCompanyId(j.userId, activeCompany.id)
    writeViewMode('accountant', j.userId)
    window.location.href = '/'
  }

  const backToCompany = async () => {
    setBusy(true)
    const r = await fetch('/api/demo/ksiegowa', { method: 'DELETE' }).catch(() => null)
    const j = r ? await r.json().catch(() => ({})) : {}
    if (!r?.ok || !j.userId) {
      setBusy(false)
      toast.error(j.error ?? t.errCompany)
      return
    }
    writeActiveCompanyId(j.userId, activeCompany.id)
    writeViewMode('client', j.userId)
    window.location.href = '/client'
  }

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
      toast.error(t.errBack)
      return
    }
    window.location.href = fromSuperAdmin ? '/nimda' : '/'
  }

  return (
    <div
      data-no-i18n
      className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-primary/30 bg-primary/5 px-4 py-2 text-sm print:hidden"
    >
      <Sparkles className="hidden h-4 w-4 shrink-0 text-primary 2xl:block" />
      <p className="min-w-0 basis-full sm:min-w-64 sm:flex-1 sm:basis-0">
        <b>Demo: {title}.</b> {accountantView ? t.accountantInfo : t.info}
      </p>
      {accountantView ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={backToCompany} disabled={busy}>
            {busy ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
            )}
            {t.backToCompany}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline" disabled={busy}>
                {busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                {t.more}
                <ChevronDown className="ml-1.5 h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {/* „Spersonalizuj demo” rozpoznaje potrzeby po polsku – w UA schowane do czasu wersji ukraińskiej */}
              <DropdownMenuItem asChild>
                <Link href="/demo">
                  <LayoutGrid /> {t.other}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setConfirm(true)}>
                <RotateCcw /> {t.reset}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {canShowAccountant && (
            <Button size="sm" variant="outline" onClick={showAccountant} disabled={busy} title={t.showAccountantHint}>
              <Briefcase className="mr-1.5 hidden h-3.5 w-3.5 2xl:block" />
              {t.showAccountant}
            </Button>
          )}
          {contact.available && (
            <Button size="sm" variant="outline" onClick={contact.show} disabled={busy}>
              <PhoneCall className="mr-1.5 hidden h-3.5 w-3.5 2xl:block" />
              {t.call}
            </Button>
          )}
          {fromSuperAdmin && currentUser && (
            <TestPanelButtons panels={[officeClient ? 'firma' : 'ksiegowa']} demoUserId={currentUser.id} />
          )}
          {returnTo !== null ? (
            <Button
              size="sm"
              onClick={backToAccount}
              disabled={busy}
              title={returnTo ? `${t.backAs} ${returnTo}` : undefined}
            >
              <LogIn className="mr-1.5 h-3.5 w-3.5" />
              {fromSuperAdmin ? t.backAdmin : t.backOwn}
            </Button>
          ) : (
            <Button size="sm" asChild>
              <Link href="/register">{t.real}</Link>
            </Button>
          )}
        </div>
      )}
      <PersonalizedSummary companyId={activeCompany.id} />
      <PersonalizeDemoDialog
        open={personalize}
        onOpenChange={setPersonalize}
        companyId={activeCompany.id}
        userId={currentUser?.id}
      />
      <DemoContactDialog
        open={contact.open}
        initialNeeds={contact.needs}
        onClose={contact.close}
        onSent={contact.sent}
      />
      <AlertDialog open={confirm} onOpenChange={o => !busy && setConfirm(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.q}</AlertDialogTitle>
            <AlertDialogDescription>{t.qd}</AlertDialogDescription>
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
