'use client'

import Link from 'next/link'
import { CLIENT_COMM_ENABLED } from '@/lib/client-comm/enabled'
import type { LucideIcon } from 'lucide-react'
import {
  AlertTriangle,
  FileDown,
  BarChart3,
  Brain,
  Gift,
  Globe,
  KeyRound,
  Landmark,
  ListChecks,
  Scale,
  MessageSquareHeart,
  Mic,
  MessagesSquare,
  MousePointerClick,
  Percent,
  Receipt,
  Rocket,
  Sparkles,
  UserCheck,
  UserPlus,
  Megaphone,
  Lightbulb,
  ShieldCheck,
  ToggleRight,
  Snowflake,
} from 'lucide-react'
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
      {
        href: '/nimda/si-msk',
        title: 'MiSKA',
        desc: 'Pytania do administracji, oceny i zgłoszenia',
        icon: Brain,
        tone: 'amber',
      },
      {
        href: '/nimda/skutecznosc-miski',
        title: AQ_UI.statsTitle,
        desc: AQ_UI.statsTile,
        icon: Brain,
        tone: 'emerald',
      },
      {
        href: '/nimda/accounting-intelligence',
        title: 'Accounting Intelligence',
        desc: 'Etap autonomii, gotowość obszarów, konflikty decyzji księgowych i dziennik dostępu',
        icon: Brain,
        tone: 'violet',
      },
      {
        href: '/nimda/wiedza-ksiegowa',
        title: 'Wiedza księgowa',
        desc: 'Rodzaje wiedzy, poziomy zatwierdzenia reguł i kandydaci z decyzji księgowych',
        icon: Brain,
        tone: 'sky',
      },
      {
        href: '/nimda/skutecznosc-podpowiedzi',
        title: 'Skuteczność podpowiedzi',
        desc: 'Decyzje księgowych wobec propozycji AI i wyniki niezależnych kontroli',
        icon: Brain,
        tone: 'cyan',
      },
      {
        href: '/nimda/whatsapp-bez-konta',
        title: 'WhatsApp: osoby bez konta',
        desc: 'Kto bez konta pytał MiSKę o przepisy i o program – numer, pytania, przycisk „Napisz”',
        icon: UserPlus,
        tone: 'emerald',
      },
      {
        href: '/nimda/rozmowy-miska',
        title: 'Rozmowy z MiSKĄ',
        desc: 'Wszystkie pytania i odpowiedzi do testów',
        icon: Brain,
        tone: 'violet',
      },
      {
        href: '/nimda/koszt-miski',
        title: 'Koszt MiSKI',
        desc: 'Pytania, tokeny i koszt AI na firmy w miesiącu',
        icon: Brain,
        tone: 'violet',
      },
      { href: '/nimda/ai-analytics', title: 'FAQ / AI', desc: 'Statystyki i ustawienia', icon: Brain, tone: 'cyan' },
    ],
  },
  {
    title: 'Rozliczenia i zużycie',
    tiles: [
      {
        href: '/nimda/obsluga',
        title: 'Administrator MiSK',
        desc: 'Wszyscy klienci i biura, koszty i marże, dostęp dla Goldfish',
        icon: Landmark,
        tone: 'emerald',
      },
      {
        href: '/nimda/koszt-wlasny',
        title: 'Koszt własny MiSK',
        desc: 'Vercel, AI, Supabase, wiadomości i pliki – razem i na firmę, wynik',
        icon: Receipt,
        tone: 'amber',
      },
      {
        href: '/nimda/whatsapp-koszty',
        title: 'WhatsApp: wiadomości i koszty',
        desc: 'Wiadomości przez numer MiSKi i koszt wg Meta: kategorie, płatne i bezpłatne, firmy',
        icon: MessagesSquare,
        tone: 'emerald',
      },
      {
        href: '/nimda/koszty-komunikacji',
        title: 'Koszty komunikacji',
        desc: 'Kto ile wysłał i ile kosztują wiadomości, zdjęcia, dokumenty i rozmowy',
        icon: MessagesSquare,
        tone: 'emerald',
      },
      {
        href: '/nimda/zuzycie-firm',
        title: 'Zużycie firm',
        desc: 'AI, pliki, baza danych i wiadomości per firma, CSV',
        icon: BarChart3,
        tone: 'emerald',
      },
      {
        href: '/nimda/moduly',
        title: 'Użycie modułów',
        desc: 'Ile firm używa modułu, czas, AI, koszt i propozycja ceny',
        icon: BarChart3,
        tone: 'violet',
      },
      {
        href: '/nimda/moduly-w-pakietach',
        title: 'Moduły w pakietach',
        desc: 'Zaznacz, w którym pakiecie moduł jest w cenie, a gdzie płatny dodatkowo',
        icon: ListChecks,
        tone: 'amber',
      },
      {
        href: '/nimda/rozliczenia',
        title: 'Rozliczenia aplikacji',
        desc: 'Cennik, licznik zużycia, faktury Goldfish',
        icon: Receipt,
        tone: 'emerald',
      },
      ...(CLIENT_COMM_ENABLED
        ? [
            {
              href: '/nimda/komunikacja-klientow',
              title: 'Komunikacja z klientami',
              desc: 'Numery od MiSK, cennik SMS/WhatsApp, salda i pakiety',
              icon: MessagesSquare,
              tone: 'emerald' as const,
            },
          ]
        : []),
      {
        href: '/nimda/prowizja-biur',
        title: 'Opłata biur (11%)',
        desc: '11% od faktur biur dla klientów',
        icon: Percent,
        tone: 'emerald',
      },
      {
        href: '/nimda/klucze-szyfrowania',
        title: 'Klucze szyfrowania',
        desc: 'Tokeny banku, KSeF i poczty: nowy klucz i przeszyfrowanie',
        icon: KeyRound,
        tone: 'emerald',
      },
    ],
  },
  {
    title: 'Klienci i sprzedaż',
    tiles: [
      {
        href: '/nimda/kraje',
        title: 'Kraje',
        desc: 'Firmy i osoby w każdej wersji: PL, SK, UA, BE, DE',
        icon: Globe,
        tone: 'sky',
      },
      {
        href: '/nimda/program-polecajacy',
        title: 'Program polecający',
        desc: 'Kto poleca, ile ma pod sobą (poziomy 1–3), prowizje i salda',
        icon: Gift,
        tone: 'emerald',
      },
      {
        href: '/nimda/leady-demo',
        title: 'Leady z demo',
        desc: 'Osoby, które weszły w „Wypróbuj demo”',
        icon: UserPlus,
        tone: 'sky',
      },
      {
        href: '/nimda/ruch',
        title: 'Wejścia i rejestracje',
        desc: 'Ile osób weszło, kliknęło i się zarejestrowało (dziś, 7 dni, źródła)',
        icon: BarChart3,
        tone: 'sky',
      },
      {
        href: '/nimda/skad-klienci',
        title: 'Skąd klienci',
        desc: '„Skąd się o nas dowiedziałeś?” z rejestracji',
        icon: Megaphone,
        tone: 'amber',
      },
      {
        href: '/nimda/czat-na-stronie',
        title: 'Czat na stronie',
        desc: 'Kontakty gości i pytania bez odpowiedzi',
        icon: MessagesSquare,
        tone: 'rose',
      },
      {
        href: '/nimda/ankieta-wartosci',
        title: 'Ankieta wartości',
        desc: 'Oceny, deklarowane ceny (UAH), branże, ranking potrzeb',
        icon: MessageSquareHeart,
        tone: 'pink',
      },
      {
        href: '/nimda/onboarding',
        title: 'Onboarding firm',
        desc: 'Profile działalności i moduły',
        icon: Sparkles,
        tone: 'emerald',
      },
      {
        href: '/nimda/potwierdzenie-firm',
        title: 'Potwierdzenie firm',
        desc: 'Nowe firmy bez dowodu, że NIP jest ich – sprawdź lub potwierdź',
        icon: ShieldCheck,
        tone: 'amber',
      },
    ],
  },
  {
    title: 'Jakość i aktywność',
    tiles: [
      {
        href: '/nimda/szanse',
        title: 'Szanse i pomysły na posty',
        desc: 'Podpowiedzi z nocnego przeglądu MiSK',
        icon: Rocket,
        tone: 'emerald',
      },
      {
        href: '/nimda/sugestie',
        title: 'Sugestie użytkowników',
        desc: 'Czego brakuje ludziom – zebrane przez MiSKę',
        icon: Lightbulb,
        tone: 'amber',
      },
      {
        href: '/nimda/bledy',
        title: 'Błędy użytkowników',
        desc: 'Czerwone komunikaty, zadania automatyczne i klucze do usług',
        icon: AlertTriangle,
        tone: 'red',
      },
      {
        href: '/nimda/poczta',
        title: 'Ochrona poczty',
        desc: 'Kwarantanna maili, zgadywanie adresów, blokady',
        icon: ShieldCheck,
        tone: 'emerald',
      },
      {
        href: '/nimda/dziennik-superadmina',
        title: 'Dziennik superadmina',
        desc: 'Kto z administracji wchodził do firm, z jakim powodem i co zmieniał',
        icon: ShieldCheck,
        tone: 'red',
      },
      {
        href: '/nimda/aktywnosc',
        title: 'Aktywność',
        desc: 'Czas, kliknięcia i ścieżki: firmy, osoby, grupy',
        icon: MousePointerClick,
        tone: 'violet',
      },
      {
        href: '/nimda/glos-samouczkow',
        title: 'Głos w samouczkach',
        desc: 'Nagraj raz teksty samouczków głosem MiSKi i posłuchaj',
        icon: Mic,
        tone: 'violet',
      },
      {
        href: '/nimda/nowy-uklad',
        title: 'Nowy układ i przełączniki',
        desc: 'Kto widzi nowy układ programu, lista pilotażu, awaryjne wyłączenie',
        icon: ToggleRight,
        tone: 'emerald',
      },
      {
        href: '/nimda/motywy',
        title: 'Motywy sezonowe',
        desc: 'Święta, Wielkanoc, wiosna, lato – auto albo ręcznie',
        icon: Snowflake,
        tone: 'sky',
      },
      {
        href: '/nimda/funkcje-ksef',
        title: 'Funkcje KSeF dla biur',
        desc: 'Włącz / wyłącz: stan KSeF klientów, pytanie do klienta, lista do zaksięgowania',
        icon: FileDown,
        tone: 'sky',
      },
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
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">{s.title}</h2>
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
                <span className="line-clamp-2 text-sm font-semibold leading-snug text-white [overflow-wrap:normal] [word-break:normal]">
                  {t.title}
                </span>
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
