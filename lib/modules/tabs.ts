import { isPlOnlyPath } from '@/lib/country/ua/pl-only'
import { isModuleKey, moduleForPath, type ModuleKey } from '@/lib/modules'
import { flatText, scoreModules } from '@/lib/modules/catalog'
import type { ViewArea } from '@/lib/team'

/**
 * Pojedyncze zakładki menu, które można ukryć bez wyłączania całego modułu (np. „Delegowanie za granicę (A1)” w Kadrach):
 * w swoim menu (company_users.hidden_tabs) albo w menu całej firmy oprócz księgowej (companies.hidden_tabs).
 *
 * Ukrycie zmienia tylko menu: ekran działa pod linkiem, dane, przypomnienia i uprawnienia zostają.
 * Zakładki, które same są modułem (Magazyn, Pojazdy…), ukrywa się jako moduł. Faktur, dokumentów, banku, podatków,
 * VAT, Wiadomości i Dostępów firmy nie ma na liście celowo – to rdzeń programu.
 * Zgodność nazw i adresów z menu pilnuje tests/ukryte-zakladki.test.ts.
 */
export interface MenuTab {
  /** Adres ekranu = klucz w bazie */
  href: string
  label: string
  /** 'oba' = menu firmy i Panel księgowej, 'firma' = tylko menu firmy, 'biuro' = tylko Panel księgowej */
  menu: 'oba' | 'firma' | 'biuro'
  /** Uprawnienie, bez którego osoba w ogóle nie ma tej zakładki w menu */
  area?: ViewArea
  /** Początki słów, po których MiSKa poznaje zakładkę (bez polskich znaków) */
  words: readonly string[]
}

const ALL_TABS: readonly MenuTab[] = [
  // Kadry i płace
  { href: '/hr/employees', label: 'Pracownicy', menu: 'biuro', area: 'hr', words: ['lista pracownikow'] },
  { href: '/hr/contracts', label: 'Umowy pracowników', menu: 'oba', area: 'hr', words: ['umowy pracownik'] },
  {
    href: '/hr/attendance',
    label: 'Listy obecności i rachunki',
    menu: 'oba',
    area: 'hr',
    words: ['listy obecnosci', 'lista obecnosci', 'liste obecnosci', 'obecnosc'],
  },
  { href: '/hr/timesheets', label: 'Czas pracy', menu: 'firma', area: 'hr', words: ['czas pracy'] },
  {
    href: '/hr/listy-godzin',
    label: 'Listy godzin (brygadziści)',
    menu: 'oba',
    area: 'timesheets',
    words: ['listy godzin', 'lista godzin', 'liste godzin', 'brygadzi'],
  },
  { href: '/hr/absences', label: 'Nieobecności', menu: 'biuro', area: 'hr', words: ['nieobecnosc'] },
  { href: '/hr/urlopy', label: 'Urlopy', menu: 'biuro', area: 'hr', words: ['urlop'] },
  { href: '/hr/delegacje', label: 'Delegacje', menu: 'biuro', area: 'hr', words: ['delegacj'] },
  {
    href: '/hr/delegowanie',
    label: 'Delegowanie za granicę (A1)',
    menu: 'oba',
    area: 'hr',
    words: ['delegowan', 'delegowanie za granic', 'delegacje za granic', 'a1'],
  },
  {
    href: '/hr/zaswiadczenia',
    label: 'Zaświadczenia o zatrudnieniu',
    menu: 'biuro',
    area: 'hr',
    words: ['zaswiadczenia', 'zaswiadczenie o zatrudnieniu'],
  },
  {
    href: '/hr/stanowiska',
    label: 'Stanowiska i jawność płac',
    menu: 'biuro',
    area: 'hr',
    words: ['stanowisk', 'jawnosc plac'],
  },
  { href: '/hr/ppk-autozapis', label: 'Autozapis do PPK 2027', menu: 'biuro', area: 'hr', words: ['ppk', 'autozapis'] },
  { href: '/hr/payroll', label: 'Płace', menu: 'biuro', area: 'hr', words: ['listy plac'] },
  { href: '/listy-plac-od-kadr', label: 'Listy płac od kadr', menu: 'biuro', words: ['listy plac od kadr'] },
  {
    href: '/hr/rozliczenie-wyplat',
    label: 'Rozliczenie wypłat',
    menu: 'oba',
    area: 'hr',
    words: ['rozliczenie wyplat', 'rozliczenia wyplat'],
  },
  {
    href: '/hr/deklaracje',
    label: 'Deklaracje PIT-11, PIT-4R',
    menu: 'biuro',
    area: 'hr',
    words: ['pit 11', 'pit 4r', 'deklaracje pit'],
  },
  {
    href: '/hr/documents',
    label: 'Dokumenty kadrowe',
    menu: 'oba',
    area: 'hr',
    words: ['dokumenty kadrow', 'dokumentow kadrowych'],
  },
  {
    href: '/hr/dokumentacja',
    label: 'Dokumentacja BHP i badania',
    menu: 'oba',
    area: 'hr',
    words: ['dokumentacja bhp', 'dokumentacje bhp', 'dokumentacji bhp'],
  },
  {
    href: '/hr/te-same-osoby',
    label: 'Te same osoby: Kadry i faktury',
    menu: 'oba',
    area: 'hr',
    words: ['te same osoby', 'tych samych osob'],
  },
  // Sprzedaż i pieniądze
  {
    href: '/invoices/price-list',
    label: 'Cennik usług i produktów',
    menu: 'oba',
    area: 'invoices',
    words: ['cennik'],
  },
  {
    href: '/invoices/offers/protokoly',
    label: 'Protokoły odbioru',
    menu: 'firma',
    area: 'invoices',
    words: ['protokoly odbioru auta'],
  },
  {
    href: '/invoices/zostan-protokolantem',
    label: 'Zostań protokolantem firmy',
    menu: 'firma',
    area: 'invoices',
    words: ['zostan protokolant', 'protokolantem'],
  },
  {
    href: '/invoices/noty',
    label: 'Noty obciążeniowe i uznaniowe',
    menu: 'biuro',
    area: 'invoices',
    words: ['noty obciazen', 'noty uznan', 'noty'],
  },
  {
    href: '/invoices/do-zaplacenia',
    label: 'Do zapłacenia',
    menu: 'firma',
    area: 'documents',
    words: ['do zaplacenia'],
  },
  // Księgowość
  {
    href: '/ksiegi/srodki-trwale',
    label: 'Środki trwałe i wyposażenie',
    menu: 'oba',
    area: 'finance',
    words: ['srodki trwale', 'srodkow trwalych', 'wyposazeni'],
  },
  { href: '/checklists', label: 'Checklisty JDG', menu: 'biuro', words: ['checklist'] },
  // Firma
  {
    href: '/client/bhp-i-obowiazki',
    label: 'BHP i obowiązki',
    menu: 'oba',
    words: ['bhp i obowiazki', 'bhp'],
  },
  {
    href: '/client/badania-sprzetu',
    label: 'Badania sprzętu',
    menu: 'firma',
    area: 'fleet',
    words: ['badania sprzetu', 'dozor', 'udt'],
  },
  // Komunikacja i narzędzia
  { href: '/poczta', label: 'Poczta', menu: 'oba', words: ['poczt'] },
  {
    href: '/analiza-plikow',
    label: 'Analiza plików Excel',
    menu: 'oba',
    words: ['analiza plikow', 'analize plikow', 'analizy plikow', 'excel'],
  },
  { href: '/ai-center', label: 'Centrum AI', menu: 'biuro', words: ['centrum ai'] },
]

/** Bez zakładek, których wersja ukraińska nie ma (lib/country/ua/pl-only.ts). */
export const MENU_TABS: readonly MenuTab[] = ALL_TABS.filter(t => !isPlOnlyPath(t.href))

const BY_HREF = new Map(MENU_TABS.map(t => [t.href, t]))

export const menuTab = (href: string): MenuTab | undefined => BY_HREF.get(href)

/** Lista z bazy albo z żądania → tylko znane adresy, bez powtórzeń. */
export function cleanHiddenTabs(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return [...new Set(v.filter((h): h is string => typeof h === 'string' && BY_HREF.has(h)))]
}

/** Zmiany { adres: true = ukryj, false = pokaż } z treści żądania; nieznane adresy są pomijane. */
export function readTabChanges(v: unknown): Record<string, boolean> {
  if (!v || typeof v !== 'object') return {}
  return Object.fromEntries(
    Object.entries(v).filter((e): e is [string, boolean] => BY_HREF.has(e[0]) && typeof e[1] === 'boolean'),
  )
}

export function applyTabChanges(hidden: readonly string[], changes: Record<string, boolean>): string[] {
  const out = new Set(cleanHiddenTabs([...hidden]))
  for (const [href, hide] of Object.entries(changes)) {
    if (hide) out.add(href)
    else out.delete(href)
  }
  return cleanHiddenTabs([...out])
}

function scoreTabs(query: string): { tab: MenuTab; score: number }[] {
  const q = flatText(query)
  if (!q.trim()) return []
  return MENU_TABS.map(tab => {
    let score = 0
    for (const w of [flatText(tab.label).trim(), ...tab.words]) {
      // bardzo krótkie słowa („a1”, „z3”) tylko jako całe słowo
      const needle = w.length <= 3 ? ` ${w} ` : ` ${w}`
      if (q.includes(needle)) score = Math.max(score, w.length + 1)
    }
    return { tab, score }
  })
    .filter(s => s.score > 0)
    .sort((a, b) => b.score - a.score)
}

/** Zakładki pasujące do słów osoby, najlepsze najpierw. Sam początek nazwy („dokumenty kadr”) też wystarcza. */
export function findTabs(query: string): MenuTab[] {
  const direct = menuTab(query.trim().split('?')[0])
  if (direct) return [direct]
  const scored = scoreTabs(query).map(s => s.tab)
  if (scored.length) return scored
  const q = flatText(query).trim()
  return q.length < 4 ? [] : MENU_TABS.filter(t => flatText(t.label).startsWith(` ${q}`))
}

export type MenuTarget = { kind: 'tab'; tab: MenuTab } | { kind: 'module'; key: ModuleKey }

/**
 * Czego dotyczy prośba do MiSKi – wspólne dla pytania na karcie „Zapisz” i dla samego zapisu, żeby osoba zatwierdzała
 * dokładnie to, co się wykona. Podana, ale nieznana zakładka = null (nigdy cały moduł zamiast niej).
 * Z samych słów: zakładka wygrywa tylko, gdy pasuje dokładniej niż moduł („ukryj kadry” = moduł).
 */
export function resolveMenuTarget(a: { modul?: unknown; zakladka?: unknown; fraza?: unknown }): MenuTarget | null {
  if (typeof a.zakladka === 'string' && a.zakladka.trim()) {
    const tab = findTabs(a.zakladka)[0]
    return tab ? { kind: 'tab', tab } : null
  }
  if (isModuleKey(a.modul)) return { kind: 'module', key: a.modul }
  const text = typeof a.fraza === 'string' ? a.fraza : ''
  const tab = scoreTabs(text)[0]
  const mod = scoreModules(text)[0]
  if (tab && (!mod || tab.score > mod.score)) return { kind: 'tab', tab: tab.tab }
  return mod ? { kind: 'module', key: mod.key } : null
}

/** Moduł, którego częścią jest zakładka (null = rdzeń albo osobny ekran). */
export const tabModule = (t: MenuTab): ModuleKey | null =>
  t.href === '/listy-plac-od-kadr' ? 'hr' : moduleForPath(t.href)
