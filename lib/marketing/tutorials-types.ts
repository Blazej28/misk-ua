/**
 * Typy publicznych samouczków (/samouczki): pokaz scenek z napisami i lektorem.
 * Plik wspólny dla PL, SK i UA – treść każdej wersji jest w lib/marketing/tutorials.ts.
 *
 * Scenka = rysunek sytuacji (art) + to, co widać obok (side: telefon z WhatsAppem, ekran programu albo dokument)
 * + zdanie lektora (say), które jest też napisem pod sceną. Rysunki składają się z gotowych klocków
 * (tło, osoby, rekwizyty, dymki), więc nowy samouczek to tylko dane – bez nowych obrazków.
 */

/** Branże, według których sortujemy samouczki. */
export type TutorialBranch = 'budowlana' | 'biuro' | 'uslugi' | 'kazda'

/** Tło sceny. */
export type ArtBg = 'office' | 'shop' | 'site' | 'street' | 'workshop' | 'home' | 'salon'

/** Kto jest na rysunku (kolor ubrania i kask są przypisane do roli). */
export type ArtWho = 'owner' | 'worker' | 'worker2' | 'accountant' | 'client' | 'mechanic'

export interface ArtPerson {
  who: ArtWho
  /** Pozycja w poziomie 0–400 (szerokość sceny). */
  x: number
  /** Trzyma telefon przy uchu albo w ręce. */
  phone?: boolean
  /** Nagrywa / mówi (fale dźwięku przy telefonie). */
  talk?: boolean
}

export type ArtProp =
  | 'invoices'
  | 'laptop'
  | 'car'
  | 'cart'
  | 'tires'
  | 'drill'
  | 'qr'
  | 'paper'
  | 'mail'
  | 'calendar'
  | 'chart'
  | 'boxes'
  | 'scaffold'
  | 'chair'
  | 'bank'
  | 'clock'
  | 'helmet-rack'
  | 'receipt'

export interface ArtBubble {
  text: string
  /** Pozycja dymka 0–400 × 0–225 (lewy górny róg). */
  x: number
  y: number
  /** Kolor ramki: dymek rozmówcy (accent) albo zwykły. */
  tone?: 'accent' | 'plain' | 'ok'
}

export interface SceneArt {
  bg: ArtBg
  people?: ArtPerson[]
  props?: ArtProp[]
  bubbles?: ArtBubble[]
  /** Duży napis na scenie, np. „2 dni później”. */
  caption?: string
}

export interface PhoneMsg {
  from: 'me' | 'it'
  text?: string
  /** Wiadomość głosowa – długość, np. „0:09”. */
  voice?: string
  /** Załącznik (nazwa pliku albo „Zdjęcie”). */
  file?: string
}

export interface AppRow {
  text: string
  sub?: string
  tag?: string
  tone?: 'ok' | 'warn' | 'info'
  action?: string
  /** Wiersz podświetla się (to, o czym mówi lektor). */
  hl?: boolean
}

export type SceneSide =
  | { kind: 'phone'; title?: string; msgs: PhoneMsg[] }
  | {
      kind: 'app'
      title: string
      tabs?: string[]
      active?: number
      rows?: AppRow[]
      card?: { title: string; text: string; buttons?: string[] }
      /** Słupki plan / wykonanie (procent wysokości). */
      chart?: { plan: number; real: number }[]
      note?: string
    }
  | { kind: 'doc'; title: string; lines: string[]; amount?: string; stamp?: string }
  | { kind: 'end'; title: string; text: string }

export interface TutorialScene {
  /** Zdanie lektora = napis pod sceną. */
  say: string
  art: SceneArt
  side: SceneSide
}

export interface Tutorial {
  slug: string
  title: string
  /** 1–2 zdania na kafelek i pod tytułem. */
  lead: string
  branches: TutorialBranch[]
  /** Nazwa funkcji w programie (jak na ekranie / w lib/marketing/features.ts). */
  feature: string
  /** Funkcja jeszcze w przygotowaniu – znaczek „Wkrótce”. */
  soon?: boolean
  scenes: TutorialScene[]
}

export interface TutorialsContent {
  lang: string
  /** Kod języka lektora (np. pl-PL). */
  voiceLang: string
  meta: { title: string; description: string }
  brand: { small: string; big: string; home: string }
  /** Pełna nazwa programu (nagłówek rozmowy na WhatsAppie w scenkach). */
  appName: string
  hero: { label: string; title: string; lead: string }
  branches: { id: TutorialBranch | 'wszystkie'; label: string; lead?: string }[]
  ui: {
    play: string
    pause: string
    again: string
    prev: string
    next: string
    voice: string
    scene: string
    scenes: string
    minutes: string
    soon: string
    watch: string
    all: string
    allFeatures: string
    register: string
    demo: string
    note: string
    noVoice: string
    feature: string
  }
  /** Adresy (różne nazwy w wersjach językowych). */
  paths: { index: string; features: string }
  tutorials: Tutorial[]
}

/** Szacowany czas trwania samouczka w minutach (tempo lektora ok. 14 znaków na sekundę + przerwy). */
export function tutorialMinutes(t: Tutorial): number {
  const chars = t.scenes.reduce((n, s) => n + s.say.length, 0)
  return Math.max(1, Math.round(((chars / 14 + t.scenes.length * 1.5) / 60) * 2) / 2)
}
