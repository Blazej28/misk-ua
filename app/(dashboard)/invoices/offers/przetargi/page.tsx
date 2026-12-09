'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  Archive,
  ArrowLeft,
  Building2,
  CalendarClock,
  Download,
  EyeOff,
  ExternalLink,
  FileText,
  Gavel,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  Send,
  Star,
  Trophy,
} from 'lucide-react'
import { OUTCOME_LABEL, priceDiff, type ArchiveStats, type TenderOutcome } from '@/lib/tenders/archive'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api } from '@/components/invoicing/api'
import { ListHeader } from '@/components/invoicing/list-layout'
import { OfferInquiryButton, type UploadedInquiryFile } from '@/components/invoicing/offer-inquiry-dialog'
import { TenderFiles, type TenderFile } from '@/components/invoicing/tender-files'
import { formatMoney } from '@/lib/invoicing/calc'
import { CATEGORY_LABEL, ORDER_TYPE_LABEL, PROVINCES, SOURCE_LABEL, TENDER_CATEGORIES, worksKind } from '@/lib/tenders/catalog'
import type { TenderListRow, TenderTab } from '@/lib/tenders/query'

interface ListResponse {
  rows: TenderListRow[]
  total: number
  page: number
  pageSize: number
  lastSyncAt: string | null
  stats?: ArchiveStats | null
}

const TABS: { key: TenderTab; label: string; icon: typeof Gavel }[] = [
  { key: 'active', label: 'Aktywne', icon: Gavel },
  { key: 'watch', label: 'Obserwowane', icon: Star },
  { key: 'results', label: 'Rozstrzygnięte', icon: Trophy },
  { key: 'archive', label: 'Archiwum', icon: Archive },
  { key: 'hidden', label: 'Ukryte', icon: EyeOff },
]

const TAB_SLUGS: Record<string, TenderTab> = {
  aktywne: 'active',
  obserwowane: 'watch',
  rozstrzygniete: 'results',
  archiwum: 'archive',
  ukryte: 'hidden',
}

const DEADLINES = [
  { key: 'all', label: 'Każdy termin' },
  { key: '7', label: 'Do 7 dni' },
  { key: '14', label: '7–14 dni' },
  { key: '30', label: '14–30 dni' },
  { key: 'later', label: 'Ponad 30 dni' },
]

const ALL = '__all'
const dt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—')
const d = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pl-PL') : '—')
const money = (v: number | null, cur?: string | null) => (v != null ? formatMoney(Number(v), cur || 'UAH') : null)

function daysLeft(iso: string | null): number | null {
  if (!iso) return null
  return Math.ceil((Date.parse(iso) - Date.now()) / 86_400_000)
}

function DeadlineBadge({ iso }: { iso: string | null }) {
  const n = daysLeft(iso)
  if (n == null) return null
  const tone = n <= 3 ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200' : n <= 7 ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200'
  const label = n < 0 ? 'po terminie' : n === 0 ? 'dziś' : n === 1 ? 'jutro' : `${n} dni`
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${tone}`}>{label}</span>
}

export default function TendersPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [tab, setTab] = useState<TenderTab>('active')
  // Bezpośredni link do zakładki: /invoices/offers/przetargi?zakladka=rozstrzygniete (aktywne, obserwowane, rozstrzygniete, archiwum, ukryte)
  useEffect(() => {
    const t = TAB_SLUGS[new URLSearchParams(window.location.search).get('zakladka') ?? '']
    if (t && t !== 'active') switchTab(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [category, setCategory] = useState('construction')
  const [province, setProvince] = useState(ALL)
  const [deadline, setDeadline] = useState('all')
  const [sort, setSort] = useState('deadline')
  const [source, setSource] = useState(ALL)
  const [qInput, setQInput] = useState('')
  const [q, setQ] = useState('')
  const [valueMin, setValueMin] = useState('')
  const [valueMax, setValueMax] = useState('')
  const [page, setPage] = useState(0)
  const [data, setData] = useState<ListResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  // Wyszukiwanie po chwili od ostatniego znaku
  useEffect(() => {
    const t = setTimeout(() => setQ(qInput.trim()), 350)
    return () => clearTimeout(t)
  }, [qInput])
  useEffect(() => setPage(0), [tab, category, province, deadline, sort, source, q, valueMin, valueMax])
  useEffect(() => {
    if (tab === 'results' && sort === 'deadline') setSort('result')
    if (tab !== 'results' && sort === 'result') setSort('deadline')
  }, [tab, sort])

  const params = useMemo(() => {
    const p = new URLSearchParams({ company_id: companyId ?? '', tab, category, deadline, sort, page: String(page) })
    if (province !== ALL) p.set('province', province)
    if (source !== ALL) p.set('source', source)
    if (q) p.set('q', q)
    if (Number(valueMin) > 0) p.set('value_min', valueMin)
    if (Number(valueMax) > 0) p.set('value_max', valueMax)
    return p.toString()
  }, [companyId, tab, category, province, deadline, sort, source, q, valueMin, valueMax, page])

  const load = useCallback(async () => {
    if (!companyId) return
    setLoading(true)
    try {
      setData(await api<ListResponse>(`/api/tenders?${params}`))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [companyId, params])
  useEffect(() => {
    load()
  }, [load])

  const refresh = async () => {
    if (!companyId) return
    setRefreshing(true)
    try {
      const r = await api<{ started: boolean }>('/api/tenders/refresh', { method: 'POST', body: JSON.stringify({ company_id: companyId }) })
      toast.success(r.started ? 'Pobieram nowe przetargi. Lista uzupełni się w ciągu kilku minut.' : 'Lista była odświeżana przed chwilą. Spróbuj za pół godziny.')
      if (r.started) setTimeout(load, 60_000)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setRefreshing(false)
    }
  }

  // Obserwowane, archiwum i ukryte: domyślnie wszystkie kategorie (żeby nic nie zginęło za filtrem „Dla budowlanki”)
  const switchTab = (t: TenderTab) => {
    if ((t === 'watch' || t === 'archive' || t === 'hidden') && category === 'construction') setCategory('all')
    if ((t === 'active' || t === 'results') && category === 'all' && tab !== 'active' && tab !== 'results') setCategory('construction')
    setTab(t)
    const slug = Object.keys(TAB_SLUGS).find(k => TAB_SLUGS[k] === t)
    const url = new URL(window.location.href)
    if (t === 'active') url.searchParams.delete('zakladka')
    else if (slug) url.searchParams.set('zakladka', slug)
    window.history.replaceState(null, '', url.toString())
  }

  // Archiwum: wynik przetargu i nasza cena
  const saveArchive = async (row: TenderListRow, patch: { outcome?: Exclude<TenderOutcome, 'pending'> | null; our_price?: string | null }) => {
    if (!companyId) return
    try {
      await api('/api/tenders/marks', { method: 'POST', body: JSON.stringify({ company_id: companyId, tender_id: row.id, ...patch }) })
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const mark = async (row: TenderListRow, status: 'watch' | 'bid' | 'hidden' | null) => {
    if (!companyId) return
    try {
      const res = await api<{ status: 'watch' | 'bid' | 'hidden' | null; kept?: boolean }>('/api/tenders/marks', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, tender_id: row.id, status }),
      })
      const next = res.status ?? null
      setData(prev =>
        prev
          ? {
              ...prev,
              rows: prev.rows.filter(r => !(r.id === row.id && ((next === 'hidden' && tab === 'active') || (next !== 'hidden' && tab === 'hidden')))).map(r => (r.id === row.id ? { ...r, mark: next } : r)),
            }
          : prev,
      )
      if (next === 'hidden') toast.success('Przetarg ukryty – znajdziesz go w zakładce „Ukryte”')
      if (tab === 'hidden' && next !== 'hidden') toast.success('Przetarg przywrócony na listę')
      if (res.kept) toast.info('Przetarg ma dodane pliki albo ofertę, więc zostaje w obserwowanych')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const setFiles = (row: TenderListRow, files: TenderFile[]) =>
    setData(prev =>
      prev ? { ...prev, rows: prev.rows.map(r => (r.id === row.id ? { ...r, files, mark: r.mark === 'bid' || r.mark === 'watch' ? r.mark : 'watch' } : r)) } : prev,
    )

  // Szkic oferty z przetargu: przypięcie do przetargu i „Obserwuj” (przed przejściem do szkicu)
  const linkOffer = (row: TenderListRow, offerId: string) => {
    if (!companyId) return
    api('/api/tenders/marks', { method: 'POST', body: JSON.stringify({ company_id: companyId, tender_id: row.id, offer_id: offerId }), keepalive: true }).catch(() => undefined)
  }

  if (!companyId) return <p className="p-6 text-muted-foreground">Wybierz firmę.</p>

  const rows = data?.rows ?? []
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 pt-2 pb-8 sm:px-6 lg:px-8">
      <ListHeader
        title="Przetargi"
        subtitle="Przetargi publiczne z e-Zamówień (Biuletyn Zamówień Publicznych) i z TED (Unia Europejska), pobierane codziennie rano. Ogłoszenia z ostatniego miesiąca z otwartym terminem składania ofert, linki do dokumentów (SWZ) i miejsca złożenia oferty, a także wyniki: kto wygrał i za ile."
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/invoices/offers">
                <ArrowLeft className="mr-1.5 h-4 w-4" /> Oferty
              </Link>
            </Button>
            <Button variant="outline" onClick={refresh} disabled={refreshing}>
              {refreshing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />} Pobierz nowe przetargi
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap gap-2">
        {TABS.map(t => (
          <Button key={t.key} size="sm" variant={tab === t.key ? 'default' : 'outline'} onClick={() => switchTab(t.key)}>
            <t.icon className="mr-1.5 h-4 w-4" /> {t.label}
          </Button>
        ))}
      </div>

      <Card>
        <CardContent className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative sm:col-span-2">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" placeholder="Szukaj: przedmiot, zamawiający, miasto…" value={qInput} onChange={e => setQInput(e.target.value)} />
          </div>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className="w-full min-w-0 [&>span]:truncate" aria-label="Kategoria">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="construction">Dla budowlanki</SelectItem>
              <SelectItem value="all">Wszystkie kategorie</SelectItem>
              {TENDER_CATEGORIES.map(c => (
                <SelectItem key={c.key} value={c.key}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={province} onValueChange={setProvince}>
            <SelectTrigger className="w-full min-w-0 [&>span]:truncate" aria-label="Województwo">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Cała Polska</SelectItem>
              {PROVINCES.map(p => (
                <SelectItem key={p} value={p}>
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex min-w-0 items-center gap-2">
            <Input inputMode="numeric" placeholder={tab === 'results' ? 'Cena od (zł)' : 'Wartość od (zł)'} value={valueMin} onChange={e => setValueMin(e.target.value.replace(/\D/g, ''))} />
            <Input inputMode="numeric" placeholder="do (zł)" value={valueMax} onChange={e => setValueMax(e.target.value.replace(/\D/g, ''))} />
          </div>
          <Select value={sort} onValueChange={setSort}>
            <SelectTrigger className="w-full min-w-0 [&>span]:truncate" aria-label="Sortowanie">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {tab === 'results' ? <SelectItem value="result">Najnowsze wyniki</SelectItem> : <SelectItem value="deadline">Najbliższy termin składania</SelectItem>}
              <SelectItem value="published">Najnowsze ogłoszenia</SelectItem>
              <SelectItem value="value">{tab === 'results' ? 'Najwyższa cena' : 'Najwyższa wartość'}</SelectItem>
            </SelectContent>
          </Select>
          <Select value={source} onValueChange={setSource}>
            <SelectTrigger className="w-full min-w-0 [&>span]:truncate" aria-label="Źródło">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Wszystkie źródła</SelectItem>
              <SelectItem value="bzp">{SOURCE_LABEL.bzp}</SelectItem>
              <SelectItem value="ted">{SOURCE_LABEL.ted}</SelectItem>
            </SelectContent>
          </Select>
          {tab === 'active' && (
            <div className="flex flex-wrap items-center gap-1.5 sm:col-span-2 lg:col-span-4">
              <CalendarClock className="mr-1 h-4 w-4 text-muted-foreground" />
              {DEADLINES.map(o => (
                <Badge key={o.key} variant={deadline === o.key ? 'default' : 'outline'} className="cursor-pointer" onClick={() => setDeadline(o.key)}>
                  {o.label}
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <span>
          {data ? (
            <>
              Znaleziono <strong className="text-foreground">{data.total.toLocaleString('pl-PL')}</strong> {tab === 'results' ? 'wyników' : tab === 'archive' ? 'przetargów w archiwum' : tab === 'hidden' ? 'ukrytych przetargów' : 'przetargów'}
            </>
          ) : (
            ' '
          )}
          {loading && <Loader2 className="ml-2 inline h-4 w-4 animate-spin" />}
        </span>
        <span>Ostatnie pobranie: {data?.lastSyncAt ? dt(data.lastSyncAt) : 'jeszcze nie było – kliknij „Pobierz nowe przetargi”'}</span>
      </div>

      {tab === 'archive' && data?.stats && <ArchiveStatsCard stats={data.stats} csvHref={`/api/tenders?${params}&format=csv`} />}

      {!data ? (
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      ) : rows.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">
            {tab === 'watch'
              ? 'Nie obserwujesz jeszcze żadnego przetargu. Kliknij gwiazdkę przy przetargu na liście „Aktywne”.'
              : tab === 'archive'
                ? 'Archiwum jest puste. Trafiają tu przetargi oznaczone „Składamy ofertę” albo z przygotowaną ofertą – po terminie składania albo po ogłoszeniu wyniku.'
                : tab === 'hidden'
                  ? 'Nie ma ukrytych przetargów.'
                  : 'Brak przetargów dla wybranych filtrów.'}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {rows.map(r => (
            <TenderCard key={r.id} r={r} companyId={companyId} onMark={mark} onOffer={linkOffer} onFiles={setFiles} onArchive={saveArchive} />
          ))}
        </div>
      )}

      {data && pages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(p => p - 1)}>
            Poprzednie
          </Button>
          <span className="text-sm text-muted-foreground">
            Strona {page + 1} z {pages}
          </span>
          <Button variant="outline" size="sm" disabled={page + 1 >= pages} onClick={() => setPage(p => p + 1)}>
            Następne
          </Button>
        </div>
      )}
    </div>
  )
}

function TenderCard({
  r,
  companyId,
  onMark,
  onOffer,
  onFiles,
  onArchive,
}: {
  r: TenderListRow
  companyId: string
  onMark: (r: TenderListRow, s: 'watch' | 'bid' | 'hidden' | null) => void
  onOffer: (r: TenderListRow, offerId: string) => void
  onFiles: (r: TenderListRow, files: TenderFile[]) => void
  onArchive: (r: TenderListRow, patch: { outcome?: Exclude<TenderOutcome, 'pending'> | null; our_price?: string | null }) => void
}) {
  const [open, setOpen] = useState(false)
  const kind = worksKind(r.cpv_main)
  const value = money(r.value_amount, r.value_currency)
  const noticeHref = `/api/tenders/${r.id}/notice?company_id=${encodeURIComponent(companyId)}`
  const docs = (r.documents ?? []).filter(doc => doc.url !== r.notice_pdf_url)
  return (
    <Card className={r.mark === 'bid' ? 'border-emerald-500/60' : r.mark === 'watch' ? 'border-amber-400/60' : undefined}>
      <CardContent className="space-y-3 p-4">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {r.category && <Badge variant="secondary">{CATEGORY_LABEL[r.category] ?? r.category}</Badge>}
              {kind && <Badge variant="outline">{kind}</Badge>}
              {r.order_type && !kind && <Badge variant="outline">{ORDER_TYPE_LABEL[r.order_type] ?? r.order_type}</Badge>}
              <span className="text-muted-foreground">{r.source === 'ted' ? 'TED (UE)' : 'BZP'} · {r.source_id}</span>
              {r.mark === 'bid' && <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">Składamy ofertę</Badge>}
            </div>
            <a href={r.notice_url ?? noticeHref} target="_blank" rel="noopener noreferrer" className="block text-base font-semibold leading-snug hover:underline">
              {r.title}
            </a>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
              {r.buyer_name && (
                <span className="inline-flex items-center gap-1">
                  <Building2 className="h-3.5 w-3.5" /> {r.buyer_name}
                </span>
              )}
              {(r.buyer_city || r.buyer_province) && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" /> {[r.buyer_city, r.buyer_province].filter(Boolean).join(', ')}
                </span>
              )}
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1 text-right">
            {r.kind === 'notice' && r.deadline_at && (
              <>
                <span className="text-xs text-muted-foreground">Termin składania</span>
                <span className="text-sm font-semibold">{dt(r.deadline_at)}</span>
                <DeadlineBadge iso={r.deadline_at} />
              </>
            )}
            {value && <span className="text-sm font-semibold">{value}</span>}
          </div>
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>Opublikowano: {d(r.published_at)}</span>
          {r.wadium_amount != null && <span>Wadium: {money(r.wadium_amount)}</span>}
          {r.cpv_main && <span>CPV {r.cpv_main}</span>}
        </div>

        {r.result_winner || r.result_status ? (
          <div className="rounded-md border bg-muted/40 p-3 text-sm">
            <div className="flex items-center gap-1.5 font-medium">
              <Trophy className="h-4 w-4 text-amber-500" /> Wynik{r.result_status ? `: ${r.result_status}` : ''} {r.result_published_at && <span className="font-normal text-muted-foreground">({d(r.result_published_at)})</span>}
            </div>
            {r.result_winner && (
              <div>
                Wygrał: <strong>{r.result_winner}</strong>
                {r.result_price != null && <> za <strong>{money(r.result_price)}</strong></>}
              </div>
            )}
            {(r.result_offers != null || r.result_min_price != null) && (
              <div className="text-muted-foreground">
                {r.result_offers != null && <>Ofert: {r.result_offers}. </>}
                {r.result_min_price != null && r.result_max_price != null && (
                  <>
                    Ceny ofert od {money(r.result_min_price)} do {money(r.result_max_price)}.
                  </>
                )}
              </div>
            )}
          </div>
        ) : null}

        {r.outcome && <ArchivePanel r={r} onSave={patch => onArchive(r, patch)} />}

        {r.description && (
          <div className="text-sm">
            <p className={open ? 'whitespace-pre-line' : 'line-clamp-2'}>{r.description}</p>
            {r.description.length > 180 && (
              <button type="button" className="text-xs text-primary hover:underline" onClick={() => setOpen(o => !o)}>
                {open ? 'Zwiń' : 'Pokaż cały opis'}
              </button>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {(r.procedure_url || r.submission_url) && r.kind === 'notice' && (
            <Button size="sm" asChild>
              <a href={(r.submission_url || r.procedure_url)!} target="_blank" rel="noopener noreferrer">
                <Send className="mr-1.5 h-4 w-4" /> Dokumenty (SWZ) i złożenie oferty
              </a>
            </Button>
          )}
          {r.offer && (
            <Button size="sm" variant="outline" className="border-emerald-500/60" asChild>
              <Link href={`/invoices/offers/${r.offer.id}`}>
                <FileText className="mr-1.5 h-4 w-4" /> Twoja oferta {r.offer.number}
              </Link>
            </Button>
          )}
          {r.kind === 'notice' && (
            <OfferInquiryButton
              companyId={companyId}
              size="sm"
              variant="secondary"
              label={r.offer ? 'Nowy szkic (AI)' : 'Przygotuj ofertę (AI)'}
              title="Oferta na przetarg (AI)"
              description="Wpisałem dane przetargu i dołączyłem pliki, które dało się pobrać automatycznie. Dodaj SWZ, przedmiar i formularz ze strony postępowania (przycisk „Dokumenty (SWZ) i złożenie oferty”) – przeciągnij je tutaj. AI dobierze pozycje z Twojego cennika i policzy ilości. Powstanie szkic oferty do sprawdzenia."
              prefill={async () => {
                const res = await api<{ text: string; files: UploadedInquiryFile[]; skipped: { name: string; reason: string }[] }>(`/api/tenders/${r.id}/files`, {
                  method: 'POST',
                  body: JSON.stringify({ company_id: companyId }),
                })
                const note = res.skipped.length ? `Nie pobrałem: ${res.skipped.map(x => `${x.name} (${x.reason})`).join('; ')}.` : null
                return { text: res.text, files: res.files, note }
              }}
              onCreated={offerId => onOffer(r, offerId)}
            />
          )}
          <Button size="sm" variant="outline" asChild>
            <a href={noticeHref} download>
              <Download className="mr-1.5 h-4 w-4" /> Pobierz ogłoszenie
            </a>
          </Button>
          {r.result_notice_url && (
            <Button size="sm" variant="outline" asChild>
              <a href={`${noticeHref}&result=1`} download>
                <Trophy className="mr-1.5 h-4 w-4" /> Pobierz wynik
              </a>
            </Button>
          )}
          {r.notice_url && (
            <Button size="sm" variant="ghost" asChild>
              <a href={r.notice_url} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="mr-1.5 h-4 w-4" /> Ogłoszenie w {r.source === 'ted' ? 'TED' : 'BZP'}
              </a>
            </Button>
          )}
          {docs.map(doc => (
            <Button key={doc.url} size="sm" variant="ghost" asChild>
              <a href={doc.url} target="_blank" rel="noopener noreferrer" download>
                <FileText className="mr-1.5 h-4 w-4" /> {doc.name}
              </a>
            </Button>
          ))}
          <div className="ml-auto flex items-center gap-1">
            <Button size="sm" variant={r.mark === 'watch' ? 'secondary' : 'ghost'} title="Obserwuj" onClick={() => onMark(r, r.mark === 'watch' ? null : 'watch')}>
              <Star className={`h-4 w-4 ${r.mark === 'watch' || r.mark === 'bid' ? 'fill-amber-400 text-amber-500' : ''}`} />
              <span className="ml-1 hidden sm:inline">Obserwuj</span>
            </Button>
            <Button size="sm" variant={r.mark === 'bid' ? 'secondary' : 'ghost'} title="Składamy ofertę" onClick={() => onMark(r, r.mark === 'bid' ? null : 'bid')}>
              <Gavel className="h-4 w-4" />
              <span className="ml-1 hidden sm:inline">Składamy ofertę</span>
            </Button>
            {r.mark !== 'hidden' ? (
              <Button size="sm" variant="ghost" title="Ukryj na liście" onClick={() => onMark(r, 'hidden')}>
                <EyeOff className="h-4 w-4" />
              </Button>
            ) : (
              <Button size="sm" variant="outline" onClick={() => onMark(r, null)}>
                Przywróć
              </Button>
            )}
          </div>
        </div>

        <TenderFiles companyId={companyId} tenderId={r.id} files={r.files ?? []} onChange={files => onFiles(r, files)} />
      </CardContent>
    </Card>
  )
}

const OUTCOME_STYLE: Record<TenderOutcome, string> = {
  won: 'bg-emerald-600 text-white hover:bg-emerald-600',
  lost: 'bg-red-600 text-white hover:bg-red-600',
  cancelled: 'bg-slate-500 text-white hover:bg-slate-500',
  pending: 'bg-amber-500 text-white hover:bg-amber-500',
}
const AUTO = '__auto'

/** Archiwum: wynik dla firmy i nasza cena vs cena zwycięzcy. */
function ArchivePanel({ r, onSave }: { r: TenderListRow; onSave: (patch: { outcome?: Exclude<TenderOutcome, 'pending'> | null; our_price?: string | null }) => void }) {
  const outcome = r.outcome ?? 'pending'
  const [price, setPrice] = useState(r.our_price != null ? String(r.our_price).replace('.', ',') : '')
  useEffect(() => setPrice(r.our_price != null ? String(r.our_price).replace('.', ',') : ''), [r.our_price])
  const diff = priceDiff(r.our_price, r.result_price)
  const savePrice = () => {
    const cur = r.our_price != null ? String(r.our_price).replace('.', ',') : ''
    if (price.trim() === cur) return
    onSave({ our_price: price.trim() || null })
  }
  return (
    <div className="grid gap-3 rounded-md border bg-muted/30 p-3 text-sm sm:grid-cols-3">
      <div className="space-y-1">
        <div className="text-xs text-muted-foreground">Wynik dla nas</div>
        <div className="flex items-center gap-2">
          <Badge className={OUTCOME_STYLE[outcome]}>{OUTCOME_LABEL[outcome]}</Badge>
          {r.outcome_auto && outcome !== 'pending' && <span className="text-xs text-muted-foreground">z ogłoszenia o wyniku</span>}
        </div>
        <Select value={r.outcome_auto ? AUTO : outcome} onValueChange={v => onSave({ outcome: v === AUTO ? null : (v as Exclude<TenderOutcome, 'pending'>) })}>
          <SelectTrigger className="h-8 w-full min-w-0 [&>span]:truncate">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={AUTO}>Automatycznie (z wyniku)</SelectItem>
            <SelectItem value="won">Wygraliśmy</SelectItem>
            <SelectItem value="lost">Przegraliśmy</SelectItem>
            <SelectItem value="cancelled">Unieważniony</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <div className="text-xs text-muted-foreground">Nasza cena brutto (zł){!r.our_price_saved && r.offer && r.our_price != null ? ` – z oferty ${r.offer.number}` : ''}</div>
        <Input className="h-8" inputMode="decimal" placeholder="np. 125 000,00" value={price} onChange={e => setPrice(e.target.value.replace(/[^\d,.\s]/g, ''))} onBlur={savePrice} onKeyDown={e => e.key === 'Enter' && savePrice()} />
      </div>
      <div className="space-y-1">
        <div className="text-xs text-muted-foreground">Cena zwycięzcy</div>
        <div className="font-semibold">{r.result_price != null ? money(r.result_price) : '—'}</div>
        {diff != null && (
          <div className={diff > 0 ? 'text-red-600' : 'text-emerald-600'}>
            {diff > 0 ? `Byliśmy drożsi o ${diff.toLocaleString('pl-PL')}%` : diff < 0 ? `Byliśmy tańsi o ${Math.abs(diff).toLocaleString('pl-PL')}%` : 'Ta sama cena'}
          </div>
        )}
      </div>
    </div>
  )
}

/** Archiwum: skuteczność i ceny z wszystkich złożonych ofert firmy + eksport do Excela (CSV). */
function ArchiveStatsCard({ stats, csvHref }: { stats: ArchiveStats; csvHref: string }) {
  const tiles: { label: string; value: string; hint?: string }[] = [
    { label: 'Złożone oferty', value: String(stats.total), hint: `czeka na wynik: ${stats.pending}, unieważnione: ${stats.cancelled}` },
    { label: 'Skuteczność', value: stats.win_rate != null ? `${stats.win_rate.toLocaleString('pl-PL')}%` : '—', hint: `wygrane ${stats.won} / przegrane ${stats.lost}` },
    { label: 'Wartość naszych ofert', value: money(stats.our_total) ?? '—', hint: `wygrane: ${money(stats.won_total) ?? '0 zł'}` },
    {
      label: 'Nasza cena vs zwycięzca',
      value: stats.avg_diff_lost != null ? `${stats.avg_diff_lost > 0 ? '+' : ''}${stats.avg_diff_lost.toLocaleString('pl-PL')}%` : '—',
      hint: 'średnio w przegranych (+ = byliśmy drożsi)',
    },
  ]
  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {tiles.map(t => (
            <div key={t.label} className="rounded-md border p-3">
              <div className="text-xs text-muted-foreground">{t.label}</div>
              <div className="text-xl font-semibold">{t.value}</div>
              {t.hint && <div className="text-xs text-muted-foreground">{t.hint}</div>}
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>Statystyki z całego archiwum firmy. Lista niżej uwzględnia filtry.</span>
          <Button size="sm" variant="outline" asChild>
            <a href={csvHref} download>
              <Download className="mr-1.5 h-4 w-4" /> Eksportuj do Excela (CSV)
            </a>
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
