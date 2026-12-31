'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { CheckCircle2, Circle, ExternalLink } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { Shared } from '@/components/work-agency/ui'
import { agencyProjects } from '@/lib/work-agency/projects'

const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">
    {children} <ExternalLink className="h-3.5 w-3.5" />
  </a>
)
const In = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href} className="underline">
    {children}
  </Link>
)

/** „Jak zacząć”: droga od założenia agencji do pierwszej osoby w pracy. Krok zalicza się sam z danych programu. */
export function AgencyStart({ d }: Shared) {
  const s = d.settings
  const steps: { title: string; done?: boolean; body: ReactNode }[] = [
    {
      title: 'Zdecyduj, co agencja będzie robić',
      body: (
        <>
          <p>
            <strong>Praca tymczasowa:</strong> to Ty zatrudniasz ludzi i kierujesz ich do pracy w innej firmie. Firma
            płaci Ci fakturę, Ty płacisz pensje i ZUS.
          </p>
          <p>
            <strong>Pośrednictwo pracy:</strong> szukasz człowieka, a umowę podpisuje z nim firma. Dostajesz
            wynagrodzenie za znalezienie osoby.
          </p>
          <p>Można robić jedno i drugie. Wybór wpisujesz we wniosku do rejestru.</p>
        </>
      ),
    },
    {
      title: 'Zarejestruj firmę z właściwym kodem PKD',
      body: (
        <p>
          Dla pośrednictwa to 78.10.Z, a dla pracy tymczasowej 78.20.Z. Spółka dopisuje je w KRS, jednoosobowa firma w
          CEIDG.
        </p>
      ),
    },
    {
      title: 'Przygotuj lokal i adres do e-Doręczeń',
      body: (
        <p>
          Przy pracy tymczasowej potrzebny jest lokal, w którym można spotkać się z pracownikiem i trzymać dokumenty.
          Urząd wysyła pisma na adres do e-Doręczeń, więc załóż go przed wnioskiem.
        </p>
      ),
    },
    {
      title: 'Złóż wniosek o wpis do rejestru agencji (KRAZ)',
      done: !!s.kraz_number,
      body: (
        <>
          <p>
            Wniosek składa się tylko przez internet, z podpisem zaufanym albo kwalifikowanym. Opłata wynosi 1000 грн i
            nie wraca, gdy urząd odmówi. Dołącz:
          </p>
          <ul className="list-disc pl-5">
            <li>zaświadczenia o braku zaległości z urzędu skarbowego, ZUS i PFRON (czasem też z KRUS),</li>
            <li>zaświadczenie o niekaralności osób, które reprezentują firmę i nią zarządzają,</li>
            <li>ich oświadczenie o braku kar za wykroczenia z ostatnich 2 lat,</li>
            <li>oświadczenie, że znasz i spełniasz warunki prowadzenia agencji,</li>
            <li>dowód wpłaty 1000 грн.</li>
          </ul>
          <p>
            Zanim zapłacisz, sprawdź numer konta i listę dokumentów w wojewódzkim urzędzie pracy dla siedziby firmy.
            Urząd ma 14 dni na wpis od kompletnego wniosku.
          </p>
          <p>
            <Out href="https://stor.praca.gov.pl/portal/kraz">Wniosek i rejestr KRAZ</Out>
          </p>
          <p>
            Po wpisie podaj numer i datę w zakładce <In href="/agencja-pracy?tab=obowiazki">„Obowiązki agencji”</In>.
          </p>
        </>
      ),
    },
    {
      title: 'Ustaw nazwę i logo agencji',
      done: !!d.brand.logo,
      body: (
        <>
          <p>
            Wpisz nazwę i wgraj logo w zakładce <In href="/agencja-pracy?tab=strona">„Strona internetowa”</In>. Pokażą
            się na górze modułu, i na fakturach przypisanych do projektów agencji. Stroną umów i sprzedawcą na fakturach
            zostaje firma, która prowadzi agencję.
          </p>
          {!d.only && (
            <p>
              Osobie, która ma pracować tylko w agencji, wyślij zaproszenie w{' '}
              <In href="/client/my-accountants">„Dostępy firmy”</In> z rolą „Tylko agencja pracy”. Zobaczy samą agencję
              i nic więcej z firmy.
            </p>
          )}
        </>
      ),
    },
    {
      title: 'Załóż pierwszy projekt i podpisz umowę z firmą',
      done: agencyProjects(d).length > 0 && d.orders.length > 0,
      body: (
        <p>
          W zakładce <In href="/agencja-pracy?tab=projekty">„Projekty”</In> dodaj na przykład budowę, kopalnię albo
          stocznię. Każdy projekt ma osobną firmę, umowę, warunki i dokumenty. Potem dodaj stanowiska: ilu ludzi, od
          kiedy i za ile. Przed pracą tymczasową trzeba mieć pisemne uzgodnienia z firmą.
        </p>
      ),
    },
    {
      title: 'Zbierz kandydatów',
      done: d.candidates.length > 0 || d.placements.length > 0,
      body: (
        <>
          <p>
            Dodawaj ich w zakładce <In href="/agencja-pracy?tab=kandydaci">„Kandydaci”</In>. W ogłoszeniach podawaj
            numer wpisu do KRAZ, a przy pracy tymczasowej napisz, że to praca tymczasowa.
          </p>
          <p>Od kandydata nie wolno brać pieniędzy za znalezienie pracy.</p>
        </>
      ),
    },
    {
      title: 'Zatrudnij i skieruj do pracy',
      done: d.placements.length > 0,
      body: (
        <>
          <p>
            Przy kandydacie kliknij „Zatrudnij”. Osoba trafi do Kadr, gdzie przygotujesz umowę, badania lekarskie,
            szkolenie BHP i zgłoszenie do ZUS (7 dni od rozpoczęcia pracy).
          </p>
          <p>
            Przy cudzoziemcu najpierw sprawdź{' '}
            {d.only ? 'pobyt i prawo do pracy' : <In href="/hr/legalizacja">„Legalizację pobytu”</In>}. Nowa agencja
            przez pierwsze 2 lata od wpisu nie może zatrudniać osób, które potrzebują zezwolenia na pracę albo
            oświadczenia.
          </p>
        </>
      ),
    },
    {
      title: 'Co roku do 31 stycznia wyślij informację do marszałka',
      body: (
        <p>
          Składa się ją przez internet za poprzedni rok, także gdy agencja nic nie zrobiła. Liczby znajdziesz w zakładce{' '}
          <In href="/agencja-pracy?tab=obowiazki">„Obowiązki agencji”</In>, a program przypomni o terminie.
        </p>
      ),
    },
  ]
  return (
    <>
      <p className="text-sm text-muted-foreground">
        Kolejne kroki dla osoby, która zakłada agencję pracy od zera. Podstawa: ustawa o rynku pracy i służbach
        zatrudnienia (art. 305–329) i ustawa o zatrudnianiu pracowników tymczasowych, stan na grudzień 2026.
      </p>
      {steps.map((x, i) => (
        <Card key={x.title}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              {x.done ? (
                <CheckCircle2
                  className="h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400"
                  aria-label="Zrobione"
                />
              ) : (
                <Circle className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
              )}
              {i + 1}. {x.title}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">{x.body}</CardContent>
        </Card>
      ))}
    </>
  )
}
