import { tool } from 'ai'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { MODULE_KEYS, MODULES, moduleFlags, moduleLabel, type ModuleFlags, type ModuleKey } from '@/lib/modules'
import {
  changeMap,
  describeModuleChange,
  findCoreArea,
  findModules,
  industryLabel,
  MODULE_CATEGORIES,
  MODULE_INFO,
  MODULE_KINDS,
  MODULES_SETTINGS_HREF,
  moduleChildren,
  planModuleChange,
  recommendedOff,
  type ModuleCategory,
} from '@/lib/modules/catalog'
import {
  getDisabledModules,
  getHiddenTabs,
  setCompanyHiddenTabs,
  setCompanyModules,
  setHiddenModules,
  setMyHiddenTabs,
} from '@/lib/modules/server'
import { findTabs, MENU_TABS, resolveMenuTarget, tabModule, type MenuTab } from '@/lib/modules/tabs'
import { isIndustry } from '@/lib/onboarding/rules'
import { noteModulesChanged } from '@/lib/onboarding/server'
import type { MiskaAssistantAction } from '@/lib/si-msk/assistant-actions-core'

/**
 * MiSKa Module Manager (Adaptive Business 360, etap 1): „Włącz magazyn”, „Chcę zarządzać pracownikami”,
 * „Gdzie są ustawienia modułów?”, „Pokaż wszystkie funkcje”, „Co polecasz mojej firmie?”, „Wyłącz przetargi”.
 *
 * - Odczyty (lista, szukaj, polec) działają od razu.
 * - Włączenie / wyłączenie w rozmowie tylko przygotowuje zmianę (WRITE_GUARDS „moduly” → karta „Zapisz”);
 *   wykonuje się po kliknięciu, z uprawnieniami osoby z tej chwili (tylko Właściciel firmy albo superadmin).
 * - Pojedyncza zakładka (lib/modules/tabs.ts, np. „Delegowanie za granicę (A1)”) idzie tymi samymi akcjami z polem `zakladka`:
 *   ukryj / pokaz = moje menu, wylacz / wlacz = menu całej firmy. Moduł i dane zostają.
 * - Wynik zawsze z bazy po zapisie (setCompanyModules zwraca zapisany stan) – MiSKa nie ogłasza sukcesu bez potwierdzenia.
 * - Linki tylko z rejestru (MODULE_INFO.href), nie z treści wygenerowanej przez model.
 */

const WRITE_ACTIONS = ['wlacz', 'wylacz'] as const
const READ_ACTIONS = ['lista', 'szukaj', 'polec'] as const
/** Tylko moje menu (każda osoba w firmie, poza podglądem „jako”) */
const MENU_ACTIONS = ['ukryj', 'pokaz'] as const

const state = (flags: ModuleFlags, k: ModuleKey) => (flags[k] ? 'włączony' : 'wyłączony')

function moduleLine(flags: ModuleFlags, k: ModuleKey): string {
  const m = MODULES.find(x => x.key === k)!
  const info = MODULE_INFO[k]
  const kids = moduleChildren(k)
  return `- ${m.label} [${state(flags, k)}; ${MODULE_KINDS[info.kind]}; ekran ${info.href}]: ${m.hint}${
    kids.length ? ` Część tego modułu: ${kids.map(c => moduleLabel(c)).join(', ')}.` : ''
  }`
}

/** Pełna lista modułów firmy pogrupowana w kategorie (odpowiedź na „Pokaż wszystkie funkcje”). */
export function moduleListText(flags: ModuleFlags): string {
  const groups = Object.keys(MODULE_CATEGORIES) as ModuleCategory[]
  const lines: string[] = [
    `Moduły tej firmy (zmienia Właściciel firmy: Ustawienia → „Ustawienia programu” → Moduły programu, ${MODULES_SETTINGS_HREF}). Rdzeń programu (faktury, KSeF, koszty, VAT i JPK, podatki i ZUS, dokumenty, bank, dostępy) działa zawsze i nie da się go wyłączyć.`,
  ]
  for (const g of groups) {
    const keys = MODULE_KEYS.filter(k => MODULE_INFO[k].category === g)
    if (!keys.length) continue
    lines.push(`${MODULE_CATEGORIES[g]}: ${keys.map(k => `${moduleLabel(k)} (${state(flags, k)})`).join(', ')}`)
  }
  return lines.join('\n')
}

/** Zakładki, które można ukryć osobno: pogrupowane wg modułu, z zaznaczeniem ukrytych. */
function tabListText(hidden: { mine: string[]; company: string[] }): string {
  const mark = (t: MenuTab) =>
    `${t.label}${t.menu === 'biuro' ? ' (tylko Panel księgowej)' : ''}${
      hidden.company.includes(t.href)
        ? ' [ukryta w całej firmie]'
        : hidden.mine.includes(t.href)
          ? ' [ukryta w menu tej osoby]'
          : ''
    }`
  const groups = new Map<string, string[]>()
  for (const t of MENU_TABS) {
    const m = tabModule(t)
    const name = m ? moduleLabel(m) : 'Pozostałe'
    groups.set(name, [...(groups.get(name) ?? []), mark(t)])
  }
  return [...groups].map(([name, tabs]) => `${name}: ${tabs.join(', ')}`).join('\n')
}

export function moduleManagerTool(o: {
  supabase: SupabaseClient
  companyId: string
  userId: string
  /** Właściciel firmy albo superadmin, nie w podglądzie „jako użytkownik” */
  canEdit: boolean
  /** Może ukrywać moduły w SWOIM menu (członek firmy, nie superadmin, nie podgląd „jako”) */
  canHide: boolean
  isSuperAdmin: boolean
  /** Księgowa firmy: zakładki ukryte w całej firmie jej nie dotyczą */
  isAccountant?: boolean
  actions: MiskaAssistantAction[]
}) {
  const { supabase, companyId, userId, canEdit, canHide, isSuperAdmin, isAccountant, actions } = o
  const akcje = [...READ_ACTIONS, ...(canHide ? MENU_ACTIONS : []), ...(canEdit ? WRITE_ACTIONS : [])]

  const readFlags = async () => {
    const disabled = await getDisabledModules(companyId)
    return disabled === null ? null : { disabled, flags: moduleFlags(disabled) }
  }

  /** Ukrycie / przywrócenie jednej zakładki – po „Zapisz” */
  const changeTab = async (tab: MenuTab, akcja: string) => {
    const forCompany = akcja === 'wlacz' || akcja === 'wylacz'
    const hide = akcja === 'ukryj' || akcja === 'wylacz'
    if (forCompany && !canEdit)
      return { ok: false, blad: 'Zakładki w menu całej firmy zmienia tylko Właściciel firmy (Ustawienia programu).' }
    if (!forCompany && !canHide) return { ok: false, blad: 'Tu nie można zmieniać menu.' }
    if (forCompany && hide && tab.menu === 'biuro')
      return {
        ok: false,
        blad: `Zakładka „${tab.label}” jest tylko w Panelu księgowej, a menu firmy jej nie ma. Można ją ukryć tylko w swoim menu.`,
      }
    const r = forCompany
      ? await setCompanyHiddenTabs(companyId, { [tab.href]: hide })
      : await setMyHiddenTabs(companyId, userId, { [tab.href]: hide })
    if (!r.ok) return { ok: false, blad: r.error }
    actions.push({ type: 'modules-changed', companyId })
    if (hide)
      return {
        ok: true,
        zapisano: forCompany
          ? `Ukryto zakładkę „${tab.label}” w menu całej firmy (księgowa widzi ją dalej). Reszta modułu i zapisane dane zostają.`
          : `Ukryto zakładkę „${tab.label}” w Twoim menu. Reszta modułu i zapisane dane zostają, a ekran działa pod linkiem.`,
        dalej: `Przywrócisz ją w Ustawieniach programu → „${forCompany ? 'Zakładki w menu firmy' : 'Zakładki w moim menu'}” albo prosząc mnie „przywróć zakładkę ${tab.label}”.`,
      }
    // Przywrócona w jednym miejscu może być dalej ukryta w drugim albo razem z całym modułem – nie obiecujemy, że ją widać
    const now = await getHiddenTabs(companyId, userId)
    const stillHidden = forCompany
      ? now.mine.includes(tab.href)
        ? 'W Twoim menu zakładka jest nadal ukryta osobno – poproś mnie „pokaż ją w moim menu”.'
        : ''
      : !isAccountant && now.company.includes(tab.href)
        ? `Zakładka jest nadal ukryta w menu całej firmy – ${canEdit ? 'poproś mnie „przywróć ją całej firmie”' : 'przywróci ją Właściciel'} albo Ustawienia programu → „Zakładki w menu firmy”.`
        : ''
    const m = tabModule(tab)
    const off = m && !isAccountant && !((await readFlags())?.flags[m] ?? true)
    return {
      ok: true,
      zapisano: [
        `Zakładka „${tab.label}” nie jest już ukryta w ${forCompany ? 'menu firmy' : 'Twoim menu'}.`,
        stillHidden,
        off
          ? `Moduł „${moduleLabel(m)}” jest wyłączony w firmie, więc zakładka pojawi się dopiero po jego włączeniu.`
          : '',
      ]
        .filter(Boolean)
        .join(' '),
      dalej: `Otwórz: ${tab.href}`,
    }
  }

  return tool({
    description:
      'Moduły programu tej firmy (np. Magazyn, Kadry i płace, Projekty, Faktury cykliczne, Pojazdy, Oferty, Wizyty, Kurierzy). ' +
      'Użyj, gdy osoba pyta, jakie funkcje ma program, gdzie są ustawienia modułów, co polecasz jej firmie, albo prosi o włączenie, ' +
      'wyłączenie, ukrycie lub przywrócenie modułu („włącz magazyn”, „chcę zarządzać pracownikami”, „potrzebuję floty”, „ukryj magazyn”). ' +
      'akcja: lista = wszystkie moduły ze stanem; szukaj = moduł pasujący do frazy (stan, opis, ekran, co jest jego częścią); ' +
      'polec = moduły typowe dla branży firmy, które są wyłączone' +
      (canHide
        ? '; ukryj / pokaz = tylko w menu TEJ osoby („ukryj magazyn”, „przywróć magazyn”, „nie potrzebuję kadr w menu”) – moduł działa dalej dla firmy i dla niej, zostaje w „Więcej” i pod linkiem'
        : '') +
      '. Pojedyncza zakładka menu (np. „Delegowanie za granicę (A1)”, „Listy obecności”, „Cennik”): gdy osoba prosi o jedną zakładkę, a nie cały moduł, podaj pole zakladka z jej nazwą – te same akcje, reszta modułu i dane zostają. ' +
      'Nigdy nie proponuj wyłączenia całego modułu zamiast jednej zakładki; „nie potrzebuję zakładki X” bez słów o całej firmie = ukryj' +
      (canEdit
        ? '; wlacz / wylacz = zmiana dla CAŁEJ firmy (podaj modul), tylko gdy osoba wyraźnie mówi o całej firmie (także z zakladka = menu wszystkich oprócz księgowej) albo prosi o włączenie modułu, którego firma nie ma. Księgowej wyłączenie nie dotyczy. Przed zmianą użyj szukaj i napisz, co się stanie; zapis dopiero po kliknięciu „Zapisz”.'
        : '. Włączyć albo wyłączyć moduł dla całej firmy może tylko Właściciel firmy. Gdy ta osoba chce modułu, którego firma nie ma, skieruj ją do Ustawienia programu → „Poproś szefa o moduł” (/settings/program#popros): opis, samouczek i przycisk „Poproś szefa”.') +
      ' Nie da się wyłączyć rdzenia (faktury, KSeF, VAT, podatki, ZUS, dokumenty, bank). Nie wymyślaj modułów, których nie ma na liście.',
    inputSchema: z.object({
      akcja: z.enum(akcje as unknown as [string, ...string[]]).describe('Co zrobić'),
      modul: z
        .enum(MODULE_KEYS as unknown as [ModuleKey, ...ModuleKey[]])
        .optional()
        .nullable()
        .describe('Klucz modułu (dla wlacz / wylacz; dla szukaj zamiast frazy)'),
      zakladka: z
        .string()
        .max(80)
        .optional()
        .nullable()
        .describe('Nazwa jednej zakładki menu do ukrycia / przywrócenia; puste, gdy chodzi o cały moduł'),
      fraza: z.string().max(120).optional().nullable().describe('Słowa osoby, np. „magazyn”, „pracownicy”, „flota”'),
    }),
    execute: async ({ akcja, modul, zakladka, fraza }) => {
      const cur = await readFlags()
      if (!cur) return { ok: false, blad: 'Nie udało się odczytać modułów firmy – spróbuj za chwilę.' }

      if (akcja === 'lista')
        return {
          ok: true,
          moduly: moduleListText(cur.flags),
          zakladki_do_ukrycia: tabListText(await getHiddenTabs(companyId, userId)),
          link: MODULES_SETTINGS_HREF,
        }

      if (akcja === 'polec') {
        const { data } = await supabase
          .from('company_onboarding')
          .select('analysis')
          .eq('company_id', companyId)
          .maybeSingle()
        const industry = (data?.analysis as { industry?: unknown } | null)?.industry
        if (!isIndustry(industry))
          return {
            ok: true,
            polecane: [],
            uwaga:
              'Branża firmy nie jest jeszcze ustalona (onboarding „Poznajmy Twoją firmę”). Zapytaj, czym zajmuje się firma, i dobierz moduły z listy (akcja lista).',
          }
        const off = recommendedOff(industry, cur.flags)
        return {
          ok: true,
          branza: industryLabel(industry),
          polecane: off.map(k => moduleLine(cur.flags, k)),
          uwaga: off.length
            ? 'To moduły typowe dla branży, ale nie każda firma ich potrzebuje – zapytaj, czy się przydadzą, zanim zaproponujesz włączenie. Nie wyłączaj niczego tylko dlatego, że jest mało używane.'
            : 'Wszystkie moduły typowe dla tej branży są już włączone.',
        }
      }

      const target = resolveMenuTarget({ modul, zakladka, fraza })
      const isRead = akcja === 'szukaj'
      if (!isRead && target?.kind === 'tab') return changeTab(target.tab, akcja)
      if (!isRead && !target && zakladka)
        return {
          ok: false,
          blad: `Nie ma zakładki „${zakladka}”, którą można ukryć osobno. Faktur, dokumentów, banku, VAT, podatków, Wiadomości i Dostępów firmy nie da się ukryć; pozostałe zakładki są w akcji lista.`,
        }
      const keys = modul ? [modul as ModuleKey] : findModules(fraza || zakladka || '')

      if (isRead) {
        const tabs = findTabs(zakladka || fraza || '').slice(0, 4)
        const hidden = tabs.length ? await getHiddenTabs(companyId, userId) : null
        const zakladki = tabs.map(t => {
          const m = tabModule(t)
          const stan = hidden?.company.includes(t.href)
            ? 'ukryta w całej firmie'
            : hidden?.mine.includes(t.href)
              ? 'ukryta w menu tej osoby'
              : 'w menu'
          return `- zakładka „${t.label}” [${stan}; ekran ${t.href}${m ? `; część modułu ${moduleLabel(m)}` : ''}] – można ukryć osobno`
        })
        if (!keys.length && zakladki.length)
          return { ok: true, zakladki, ustawienia: MODULES_SETTINGS_HREF, mozesz_zmienic: canEdit }
        if (!keys.length) {
          const core = findCoreArea(fraza ?? '')
          if (core)
            return {
              ok: true,
              rdzen: `„${core.label}” to część rdzenia programu (${core.href}) – działa zawsze i nie da się tego wyłączyć, bo dotyczy obowiązków prawnych i spójności danych.`,
            }
          return {
            ok: true,
            brak: 'Nie ma takiego modułu. Pokaż listę modułów (akcja lista) albo zapytaj o szczegóły.',
          }
        }
        return {
          ok: true,
          moduly: keys.slice(0, 3).map(k => moduleLine(cur.flags, k)),
          ...(zakladki.length ? { zakladki } : {}),
          ustawienia: MODULES_SETTINGS_HREF,
          mozesz_zmienic: canEdit,
        }
      }

      // ukryj / pokaz – tylko menu tej osoby, po „Zapisz”
      if (akcja === 'ukryj' || akcja === 'pokaz') {
        if (!canHide) return { ok: false, blad: 'Tu nie można zmieniać menu.' }
        const key = keys[0]
        if (!key) return { ok: false, blad: 'Nie wiem, o który moduł chodzi – podaj nazwę modułu.' }
        const hide = akcja === 'ukryj'
        const r = await setHiddenModules(companyId, userId, { [key]: hide })
        if (!r.ok) return { ok: false, blad: r.error }
        if (r.hidden.includes(key) !== hide) return { ok: false, blad: 'Nie udało się zmienić menu.' }
        actions.push({ type: 'modules-changed', companyId })
        return {
          ok: true,
          zapisano: hide
            ? `Ukryto „${moduleLabel(key)}” w Twoim menu. Moduł działa dalej dla firmy i dla Ciebie – znajdziesz go w „Więcej” albo w Ustawieniach programu → „Moduły w moim menu”.`
            : `„${moduleLabel(key)}” jest znowu w Twoim menu.`,
          ...(hide ? {} : { dalej: `Otwórz moduł: ${MODULE_INFO[key].href}` }),
        }
      }

      // wlacz / wylacz – tu dochodzimy dopiero po „Zapisz” (guardWriteTools)
      if (!canEdit) return { ok: false, blad: 'Moduły włącza i wyłącza tylko Właściciel firmy (Ustawienia programu).' }
      const key = keys[0]
      if (!key) return { ok: false, blad: 'Nie wiem, o który moduł chodzi – podaj nazwę modułu.' }
      const plan = planModuleChange(cur.disabled, key, akcja === 'wlacz')
      if (plan.noop) return { ok: true, zapisano: describeModuleChange(plan), link: MODULE_INFO[key].href }
      const r = await setCompanyModules(companyId, changeMap(plan), { isSuperAdmin, userId })
      if (!r.ok) return { ok: false, blad: r.error }
      // potwierdzenie z bazy: stan po zapisie musi być taki, o jaki prosiła osoba
      if (r.modules[key] !== plan.on)
        return { ok: false, blad: `Nie udało się ${plan.on ? 'włączyć' : 'wyłączyć'} modułu „${moduleLabel(key)}”.` }
      await noteModulesChanged(companyId, userId, r.modules)
      actions.push({ type: 'modules-changed', companyId })
      return {
        ok: true,
        zapisano: [
          `${plan.on ? 'Włączono' : 'Wyłączono'} moduł „${moduleLabel(key)}” w całej firmie.`,
          plan.together.length
            ? `Razem z nim włączono: ${plan.together.map(t => `„${moduleLabel(t.key)}”`).join(', ')}.`
            : '',
          plan.hiddenChildren.length
            ? `Zniknęło też: ${plan.hiddenChildren.map(k => `„${moduleLabel(k)}”`).join(', ')}.`
            : '',
          plan.on ? '' : 'Zapisane dane zostają.',
        ]
          .filter(Boolean)
          .join(' '),
        dalej: plan.on
          ? `Otwórz moduł: ${MODULE_INFO[key].href}`
          : `Przywrócisz go w Ustawieniach programu (${MODULES_SETTINGS_HREF}) albo prosząc mnie „przywróć ${moduleLabel(key).toLowerCase()}”.`,
      }
    },
  })
}
