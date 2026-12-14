'use client'

import Link from 'next/link'
import type { LucideIcon } from 'lucide-react'
import {
  AlertTriangle,
  BarChart3,
  Brain,
  Gift,
  KeyRound,
  MessageSquareHeart,
  MessagesSquare,
  MousePointerClick,
  Percent,
  Receipt,
  Sparkles,
  UserCheck,
  UserPlus, Lightbulb , ShieldCheck } from 'lucide-react'
import { AQ_UI } from '@/lib/si-msk/answer-quality-texts'

/** Kolory ikon (pełne klasy, żeby Tailwind je zobaczył). */
const TONE = {
  amber: 'bg-amber-500/15 text-amber-400',
  emerald: 'bg-emerald-500/15 text-emerald-400',
  violet: 'bg-violet-500/15 text-violet-400',
  rose: 'bg-rose-500/15 text-rose-400',
  sky: 'bg-sky-500/15 text-sky-400',
  red: 'bg-red-500/15 text-red-400',
  pink: 'bg-pink-500/15 text-pink-400',
  cyan: 'bg-cyan-500/15 text-cyan-400',
} as const

interface Tile {
  href: string
  title: string
  desc: string
  icon: LucideIcon
  tone: keyof typeof TONE
}

export const ADMIN_SECTIONS: { title: string; tiles: Tile[] }[] = [
  {
    title: 'MiSKA i AI',
    tiles: [
      { href: '/nimda/si-msk', title: 'MiSKA', desc: 'Pytania do administracji, oceny i zgłoszenia', icon: Brain, tone: 'amber' },
      { href: '/nimda/skutecznosc-miski', title: AQ_UI.statsTitle, desc: AQ_UI.statsTile, icon: Brain, tone: 'emerald' },
      { href: '/nimda/rozmowy-miska', title: 'Rozmowy z MiSKĄ', desc: 'Wszystkie pytania i odpowiedzi do testów', icon: Brain, tone: 'violet' },
      { href: '/nimda/koszt-miski', title: 'Koszt MiSKI', desc: 'Pytania, tokeny i koszt AI na firmy w miesiącu', icon: Brain, tone: 'violet' },
      { href: '/nimda/ai-analytics', title: 'FAQ / AI', desc: 'Statystyki i ustawienia', icon: Brain, tone: 'cyan' },
    ],
  },
  {
    title: 'Rozliczenia i zużycie',
    tiles: [
      { href: '/nimda/zuzycie-firm', title: 'Zużycie firm', desc: 'AI, pliki, baza danych i wiadomości per firma, CSV', icon: BarChart3, tone: 'emerald' },
      { href: '/nimda/rozliczenia', title: 'Rozliczenia aplikacji', desc: 'Cennik, licznik zużycia, faktury VTask', icon: Receipt, tone: 'emerald' },
      { href: '/nimda/komunikacja-klientow', title: 'Komunikacja z klientami', desc: 'Numery od MiSK, cennik SMS/WhatsApp, salda i pakiety', icon: MessagesSquare, tone: 'emerald' },
      { href: '/nimda/prowizja-biur', title: 'Prowizja od biur', desc: '11% od faktur biur dla klientów', icon: Percent, tone: 'emerald' },
      { href: '/nimda/program-polecajacy', title: 'Program polecający', desc: 'Prowizje 5% / 3,5% / 1,5%, linki i salda', icon: Gift, tone: 'emerald' },
      { href: '/nimda/klucze-szyfrowania', title: 'Klucze szyfrowania', desc: 'Tokeny KSeF, poczty i integracji: nowy klucz i przeszyfrowanie', icon: KeyRound, tone: 'emerald' },
    ],
  },
  {
    title: 'Klienci i sprzedaż',
    tiles: [
      { href: '/nimda/leady-demo', title: 'Leady z demo', desc: 'Osoby, które weszły w „Wypróbuj demo”', icon: UserPlus, tone: 'sky' },
      { href: '/nimda/czat-na-stronie', title: 'Czat na stronie', desc: 'Kontakty gości i pytania bez odpowiedzi', icon: MessagesSquare, tone: 'rose' },
      { href: '/nimda/ankieta-wartosci', title: 'Ankieta wartości', desc: 'Oceny, deklarowane ceny (UAH), branże, ranking potrzeb', icon: MessageSquareHeart, tone: 'pink' },
      { href: '/nimda/onboarding', title: 'Onboarding firm', desc: 'Profile działalności, moduły, potrzeby klientów', icon: Sparkles, tone: 'emerald' },
      { href: '/nimda/potwierdzenie-firm', title: 'Potwierdzenie firm', desc: 'Nowe firmy bez dowodu, że identyfikator jest ich – sprawdź lub potwierdź', icon: ShieldCheck, tone: 'amber' },
      { href: '/nimda/ksiegowe-prywatne', title: 'Księgowe prywatne', desc: 'Lista księgowych do wyboru w koncie prywatnym', icon: UserCheck, tone: 'amber' },
    ],
  },
  {
    title: 'Jakość i aktywność',
    tiles: [
      { href: '/nimda/sugestie', title: 'Sugestie użytkowników', desc: 'Czego brakuje ludziom – zebrane przez MiSKę', icon: Lightbulb, tone: 'amber' },
      { href: '/nimda/bledy', title: 'Błędy użytkowników', desc: 'Czerwone komunikaty: kto, kiedy, firma, ekran', icon: AlertTriangle, tone: 'red' },
      { href: '/nimda/aktywnosc', title: 'Aktywność', desc: 'Wejścia i czas na panelach per firma', icon: MousePointerClick, tone: 'violet' },
    ],
  },
]

/**
 * Skróty panelu superadmina pogrupowane w sekcje. Każdy kafelek ma tę samą wysokość:
 * ikona nad tytułem, tytuł i opis maks. 2 linie, słowa nie są łamane w środku.
 */
export function AdminTiles() {
  return (
    <div className="space-y-5">
      {ADMIN_SECTIONS.map(s => (
        <section key={s.title} aria-label={s.title}>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">{s.title}</h2>
          <div className="grid auto-rows-fr grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
            {s.tiles.map(t => (
              <Link
                key={t.href}
                href={t.href}
                className="group flex h-full min-h-[132px] flex-col gap-2 rounded-xl border border-zinc-800 bg-zinc-900 p-3 transition-colors hover:border-zinc-600 hover:bg-zinc-800/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500"
              >
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${TONE[t.tone]}`}>
                  <t.icon className="h-5 w-5" />
                </span>
                <span className="line-clamp-2 text-sm font-semibold leading-snug text-white [overflow-wrap:normal] [word-break:normal]">{t.title}</span>
                <span className="line-clamp-2 text-xs leading-snug text-zinc-400" title={t.desc}>
                  {t.desc}
                </span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
