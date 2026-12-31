// Nowy układ (flaga workspace_v2): drzewo menu firmy i biura ułożone z tych samych pozycji co menu klasyczne.
// Wejściem są pozycje już przefiltrowane przez uprawnienia, moduły i formę firmy (use-nav-model.tsx), więc nowe menu
// nie może pokazać niczego ponad klasyczne. Pozycja spoza list trafia do „Pozostałe” – nic nie ginie.
import { AGENCY_TABS, agencyHref } from '@/lib/work-agency/tabs'
import {
  Building2,
  Calculator,
  CalendarCheck,
  CalendarClock,
  FolderOpen,
  HardHat,
  Landmark,
  MessageSquare,
  MoreHorizontal,
  Settings,
  ShoppingCart,
  TrendingUp,
  Users2,
  UserSearch,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { activeHrefIn, type V2Section } from './panel-v2'

export type WsItem = {
  title: string
  href: string
  icon: LucideIcon
  badge?: number | null
  also?: string[]
  /** Podtytuł w długiej sekcji (np. „Raporty” w „Więcej”) */
  group?: string
}
export type WsSection = { id: string; title: string; icon: LucideIcon; items: WsItem[] }

type SectionDef = {
  id: string
  title: string
  icon: LucideIcon
  hrefs: string[]
  /** Nazwy inne niż w menu klasycznym */
  names?: Record<string, string>
  also?: Record<string, string[]>
}

const HR = (href: string) => /^\/(hr|listy-plac-od-kadr)(\/|$|\?)/.test(href)

export const FIRM_SECTIONS: SectionDef[] = [
  {
    id: 'ws-today',
    title: 'Dziś',
    icon: CalendarCheck,
    hrefs: ['/client'],
    names: { '/client': 'Dziś' },
    also: { '/client': ['/client/potrzebujemy'] },
  },
  { id: 'ws-docs', title: 'Dokumenty', icon: FolderOpen, hrefs: ['/client/documents'] },
  {
    id: 'ws-sales',
    title: 'Sprzedaż',
    icon: TrendingUp,
    hrefs: [
      '/invoices',
      '/invoices/recurring',
      '/invoices/offers',
      '/invoices/price-list',
      '/invoices/wz',
      '/invoices/offers/protokoly',
      '/invoices/protokoly-robot',
      '/invoices/zostan-protokolantem',
      '/protokolant',
    ],
  },
  {
    id: 'ws-costs',
    title: 'Koszty',
    icon: ShoppingCart,
    hrefs: ['/invoices?tab=purchases', '/invoices/wz-od-dostawcow'],
    names: { '/invoices?tab=purchases': 'Faktury kosztowe' },
  },
  {
    id: 'ws-money',
    title: 'Pieniądze',
    icon: Wallet,
    hrefs: ['/invoices/do-zaplacenia', '/invoices/bank/accounts', '/client/taxes'],
  },
  { id: 'ws-agency', title: 'Agencja pracy', icon: UserSearch, hrefs: AGENCY_TABS.map(([t]) => agencyHref(t)) },
  {
    id: 'ws-ops',
    title: 'Operacje',
    icon: HardHat,
    hrefs: [
      '/invoices/projects',
      '/invoices/projects/pracownicy',
      '/czas-zlecen',
      '/wizyty',
      '/przechowalnia',
      '/historia-pojazdow',
      '/zlecenia',
      '/wypozyczalnia',
      '/najem',
      '/receptury',
      '/karnety',
      '/reklamacje',
      '/invoices/warehouse',
      '/produkcja/karty',
      '/produkcja/zamowienia',
      '/produkcja/niezgodnosci',
      '/client/vehicles',
      '/karty-paliwowe',
      '/client/bhp-i-obowiazki',
      '/client/leases',
      '/client/insurance',
      '/client/badania-sprzetu',
    ],
  },
]

/** „Więcej” w firmie: podtytuł → adresy (Kadry osobno, można je przypiąć do menu). */
export const FIRM_MORE: [string, string[]][] = [
  ['Raporty', ['/client/reports', '/analiza-plikow']],
  ['Księgowość (podgląd)', ['/ksiegi', '/ksiegi/srodki-trwale', '/invoices/vat']],
  ['Komunikacja', ['/messages', '/poczta', '/whatsapp', '/si-msk']],
  ['Firma', ['/client/my-accountants', '/program-polecajacy', '/client/koszt-misk']],
]

export const OFFICE_SECTIONS: SectionDef[] = [
  {
    id: 'ws-today',
    title: 'Dziś',
    icon: CalendarCheck,
    hrefs: ['/'],
    names: { '/': 'Dziś' },
    also: { '/': ['/moj-dzien', '/companies/do-zrobienia'] },
  },
  {
    id: 'ws-clients',
    title: 'Klienci',
    icon: Building2,
    hrefs: ['/companies', '/companies/statusy', '/companies/forma-opodatkowania', '/przeniesienie'],
    names: { '/companies': 'Lista klientów', '/companies/statusy': 'Tablica statusów' },
  },
  {
    id: 'ws-exceptions',
    title: 'Dokumenty i wyjątki',
    icon: FolderOpen,
    hrefs: ['/all-documents?scope=mine', '/companies/ksef', '/companies/protokoly-przekazania'],
    names: { '/companies/ksef': 'KSeF klientów' },
  },
  {
    id: 'ws-deadlines',
    title: 'Terminy',
    icon: CalendarClock,
    hrefs: ['/kalendarz', '/tax-obligations/klienci', '/companies/zus', '/jpk-klientow'],
    names: {
      '/tax-obligations/klienci': 'Składki i podatki klientów',
      '/companies/zus': 'ZUS klientów',
      '/jpk-klientow': 'JPK i UPO klientów',
    },
  },
  {
    id: 'ws-comm',
    title: 'Komunikacja',
    icon: MessageSquare,
    hrefs: ['/messages', '/poczta', '/companies/komunikaty', '/whatsapp', '/si-msk', '/ai-center'],
  },
  {
    id: 'ws-office',
    title: 'Biuro',
    icon: Landmark,
    hrefs: [
      '/biuro/faktury',
      '/companies/czas-pracy',
      '/biuro/zespol',
      '/biuro/aml',
      '/analiza-plikow',
      '/program-polecajacy',
    ],
  },
]

const pathOf = (href: string) => href.split('?')[0]

function uniqueByHref(items: WsItem[]): WsItem[] {
  const seen = new Set<string>()
  return items.filter(i => !seen.has(i.href) && !!seen.add(i.href))
}

function pickSections(defs: SectionDef[], items: WsItem[], placed: Set<string>): WsSection[] {
  return defs
    .map(({ hrefs, names, also, ...s }) => ({
      ...s,
      items: hrefs.flatMap(h => {
        const item = items.find(i => i.href === h)
        if (!item) return []
        placed.add(h)
        return [
          {
            ...item,
            group: undefined,
            title: names?.[h] ?? item.title,
            also: [...(item.also ?? []), ...(also?.[h] ?? [])],
          },
        ]
      }),
    }))
    .filter(s => s.items.length > 0)
}

/** Menu firmy: Dziś | Dokumenty | Sprzedaż | Koszty | Pieniądze | Operacje | (Kadry) | Więcej. */
export function buildFirmWorkspace(
  visible: WsItem[],
  management: WsItem[],
  opts: { hrPinned: boolean },
): { main: WsSection[]; more: WsSection | null } {
  const items = uniqueByHref(visible)
  const placed = new Set<string>()
  const main = pickSections(FIRM_SECTIONS, items, placed)
  const hr = items.filter(i => HR(i.href))
  hr.forEach(i => placed.add(i.href))
  if (opts.hrPinned && hr.length) main.push({ id: 'ws-hr', title: 'Kadry', icon: Users2, items: hr })
  const more: WsItem[] = opts.hrPinned ? [] : hr.map(i => ({ ...i, group: 'Kadry i płace' }))
  for (const [group, hrefs] of FIRM_MORE)
    for (const h of hrefs) {
      const item = items.find(i => i.href === h)
      if (!item) continue
      placed.add(h)
      more.push({ ...item, group })
    }
  more.push(...items.filter(i => !placed.has(i.href)).map(i => ({ ...i, group: 'Pozostałe' })))
  const shown = new Set([...main.flatMap(s => s.items), ...more].map(i => i.href))
  more.push(
    ...uniqueByHref(management)
      .filter(i => !shown.has(i.href))
      .map(i => ({ ...i, group: 'Ustawienia' })),
  )
  return {
    main,
    more: more.length ? { id: 'ws-more', title: 'Więcej', icon: MoreHorizontal, items: more } : null,
  }
}

/**
 * Menu biura: Dziś | Klienci | Dokumenty i wyjątki | Terminy | Komunikacja | Biuro – sprawy wszystkich klientów,
 * osobno od działów jednego, wybranego klienta (client) i ustawień.
 */
export function buildOfficeWorkspace(input: {
  /** Panel biura 2.0 i zakładki „Klienci” */
  office: WsItem[]
  /** Działy wybranego klienta (Panel 2.0: Sprzedaż, Koszty, Bank…, Kadry, Pełna księgowość) */
  client: V2Section[]
  /** Pełna lista menu 1.0: są w niej pozycje, których Panel 2.0 nie miał */
  classic: WsItem[]
  management: WsItem[]
}): { main: WsSection[]; client: WsSection[]; settings: WsSection | null } {
  const items = uniqueByHref([...input.office, ...input.client.flatMap(s => s.items), ...input.classic])
  const placed = new Set<string>()
  const main = pickSections(OFFICE_SECTIONS, items, placed)
  // „Klienci” w Panelu 2.0 obejmowały swoje zakładki (also); tu mają własne pozycje, więc podświetla się właściwa
  for (const s of main) for (const i of s.items) i.also = i.also?.filter(h => !placed.has(h))
  const client: WsSection[] = input.client
    .map(s => ({ ...s, items: s.items.filter(i => !placed.has(i.href)) }))
    .filter(s => s.items.length > 0)
  client.forEach(s => s.items.forEach(i => placed.add(i.href)))
  main.forEach(s => s.items.forEach(i => i.also?.forEach(h => placed.add(h))))
  const paths = new Set([...placed].map(pathOf))
  const left = items.filter(i => !placed.has(i.href) && !paths.has(pathOf(i.href)))
  const leftHr = left.filter(i => HR(i.href))
  if (leftHr.length) {
    const hr = client.find(s => s.items.some(i => i.href === '/hr' || i.href === '/hr/employees'))
    if (hr) hr.items = [...hr.items, ...leftHr]
    else client.push({ id: 'v2-hr', title: 'Kadry i płace', icon: Users2, items: leftHr })
  }
  const rest = left.filter(i => !HR(i.href))
  if (rest.length) client.push({ id: 'ws-rest', title: 'Pozostałe', icon: Calculator, items: rest })
  const settings = uniqueByHref(input.management).filter(i => !placed.has(i.href))
  return {
    main,
    client,
    settings: settings.length ? { id: 'ws-settings', title: 'Ustawienia', icon: Settings, items: settings } : null,
  }
}

/** Która pozycja i sekcja pasuje do bieżącej strony (najdłuższy pasujący adres; przy remisie pierwsza sekcja). */
export function activeInSections(sections: WsSection[], pathname: string, search: string) {
  const href = activeHrefIn(
    sections.flatMap(s => s.items),
    pathname,
    search,
  )
  return { href, sectionId: sections.find(s => s.items.some(i => i.href === href))?.id }
}

const FIRM_MOBILE = ['ws-today', 'ws-docs', 'ws-money', 'ws-sales', 'ws-costs', 'ws-hr', 'ws-ops']
const OFFICE_MOBILE = ['ws-today', 'ws-clients', 'ws-exceptions', 'ws-comm', 'ws-deadlines']

/**
 * Dolny pasek na telefonie. Firma: 3 wejścia i „+ Skanuj” pośrodku, biuro: 4 wejścia; ostatnie miejsce to „Więcej”.
 * Gdy osoba nie ma dostępu do działu, na jego miejsce wchodzi kolejny z listy.
 */
export function mobileTabs(kind: 'firm' | 'office', main: WsSection[]): WsSection[] {
  return (kind === 'firm' ? FIRM_MOBILE : OFFICE_MOBILE)
    .map(id => main.find(s => s.id === id))
    .filter((s): s is WsSection => !!s)
    .slice(0, kind === 'firm' ? 3 : 4)
}

/** Sekcja z podtytułami → osobne grupy (ekran „Więcej” na telefonie). */
export function splitByGroup(section: WsSection | null): { id: string; title: string; items: WsItem[] }[] {
  const out: { id: string; title: string; items: WsItem[] }[] = []
  for (const item of section?.items ?? []) {
    const title = item.group ?? section!.title
    const g = out.find(x => x.title === title)
    if (g) g.items.push(item)
    else out.push({ id: `${section!.id}:${title}`, title, items: [item] })
  }
  return out
}
