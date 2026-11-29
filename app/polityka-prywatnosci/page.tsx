import type { Metadata } from 'next'
import Link from 'next/link'
import { PRIVACY_POLICY_VERSION, PRIVACY_PROCESSORS, privacyController } from '@/lib/privacy/policy'

export const metadata: Metadata = {
  title: 'Polityka prywatności – Moja Super Księgowa',
  description: 'Jak chronimy dane firm i osób prywatnych, w tym przy korzystaniu z AI.',
}

export const dynamic = 'force-static'

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="space-y-2 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </section>
  )
}

export default function PrivacyPolicyPage() {
  const c = privacyController()
  const versionDate = new Date(PRIVACY_POLICY_VERSION).toLocaleDateString('pl-PL', { year: 'numeric', month: 'long', day: 'numeric' })
  return (
    <main className="min-h-screen bg-background px-4 py-10">
      <article className="mx-auto max-w-3xl space-y-8">
        <header className="space-y-2">
          <p className="flex flex-wrap gap-4 text-sm">
            <Link href="/login" className="text-primary hover:underline">← Wróć do aplikacji</Link>
            <Link href="/o-nas" className="text-primary hover:underline">O nas</Link>
            <Link href="/regulamin" className="text-primary hover:underline">Regulamin</Link>
            <Link href="/umowa-powierzenia" className="text-primary hover:underline">Umowa powierzenia</Link>
          </p>
          <h1 className="text-2xl font-bold">Polityka prywatności i ochrona danych (RODO)</h1>
          <p className="text-sm text-muted-foreground">Wersja z {versionDate}</p>
        </header>

        <Section title="1. Kto odpowiada za dane">
          <p>
            Administratorem danych kont użytkowników jest {c.name}
            {c.address ? `, ${c.address}` : ''}.
            {c.email ? <> Kontakt w sprawach danych osobowych: <a className="text-primary underline" href={`mailto:${c.email}`}>{c.email}</a>.</> : ' Kontakt w sprawach danych osobowych: przez Wiadomości w aplikacji.'}
          </p>
          <p>
            Dane, które firma wprowadza do aplikacji (faktury, kontrahenci, pracownicy, wyciągi bankowe), należą do tej firmy.
            Firma jest ich administratorem, a my przetwarzamy je w jej imieniu, wyłącznie po to, żeby aplikacja działała, na podstawie{' '}
            <Link href="/umowa-powierzenia" className="text-primary underline">umowy powierzenia przetwarzania danych</Link> (art. 28 RODO).
          </p>
          <p>
            Inspektor Ochrony Danych: nie wyznaczyliśmy inspektora, ponieważ przepisy (art. 37 RODO) nie nakładają na nas takiego obowiązku.
            Wszystkie sprawy dotyczące danych osobowych prowadzi zarząd spółki, kontakt jak wyżej.
          </p>
        </Section>

        <Section title="2. Jakie dane przetwarzamy i po co">
          <ul className="list-disc space-y-1 pl-5">
            <li>Dane konta: imię i nazwisko, e-mail, telefon, rola w firmie. Cel: logowanie i bezpieczeństwo konta.</li>
            <li>Dane firm i ich kontrahentów: NIP, adresy, faktury, płatności, dokumenty. Cel: prowadzenie księgowości, wystawianie faktur, KSeF, rozliczenia.</li>
            <li>Dane pracowników (moduł Kadry): w zakresie potrzebnym do umów, ewidencji i list płac.</li>
            <li>Dane techniczne: adres IP i przeglądarka przy logowaniu i akceptacji tej polityki. Cel: bezpieczeństwo i rozliczalność.</li>
            <li>Czat MiSKA na stronie (dla osób niezalogowanych): treść pytań i odpowiedzi oraz skrót adresu IP (sam adres nie jest zapisywany), a jeśli je zostawisz, imię, telefon lub e-mail. Cel: odpowiedź na pytania o program, kontakt zwrotny na Twoją prośbę i ochrona przed nadużyciami. Czat odpowiada wyłącznie z opisu programu i nie ma dostępu do danych klientów.</li>
          </ul>
          <p>Podstawy prawne: wykonanie umowy (art. 6 ust. 1 lit. b RODO), obowiązki podatkowe i rachunkowe (lit. c) oraz nasz prawnie uzasadniony interes w zapewnieniu bezpieczeństwa (lit. f).</p>
        </Section>

        <Section title="3. Sztuczna inteligencja (AI) a Twoje dane">
          <p>Aplikacja korzysta z modeli AI do odczytu faktur, wyciągów, umów i protokołów oraz w asystencie MiSKA. Zasady:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li><strong>Dane zostają w naszej bazie.</strong> Do modelu AI trafia tylko dokument lub fragment danych potrzebny do jednej odpowiedzi, a wynik zapisujemy u siebie.</li>
            <li><strong>Brak trenowania na Twoich danych.</strong> Korzystamy wyłącznie z płatnych, komercyjnych usług AI. Ich warunki zabraniają używania danych klientów do trenowania modeli, a każde zapytanie wysyłamy z ustawieniem, które kieruje je tylko do dostawców nietrenujących na danych.</li>
            <li><strong>Bez zapisywania treści.</strong> Zapytania wysyłamy z ustawieniem „Zero Data Retention”: dostawca usuwa treść zaraz po udzieleniu odpowiedzi. Wyjątkiem są sytuacje wymagane prawem albo wykrycie naruszenia zasad bezpieczeństwa dostawcy.</li>
            <li><strong>Minimalizacja.</strong> Numer PESEL w odczytywanych dokumentach zastępujemy znacznikiem „[PESEL]”, zanim tekst trafi do AI. Asystent MiSKA widzi wyłącznie dane firmy, do której użytkownik ma dostęp, w zakresie jego roli.</li>
            <li><strong>Bez decyzji automatycznych.</strong> AI podpowiada i odczytuje dane, ale nie podejmuje wobec Ciebie decyzji wywołujących skutki prawne. Wynik zawsze możesz poprawić.</li>
          </ul>
        </Section>

        <Section title="4. Komu powierzamy dane">
          <p>Korzystamy z dostawców usług, którzy przetwarzają dane wyłącznie na nasze polecenie, na podstawie umów powierzenia (DPA):</p>
          <ul className="list-disc space-y-1 pl-5">
            {PRIVACY_PROCESSORS.map(p => (
              <li key={p.name}><strong>{p.name}</strong>: {p.purpose}.</li>
            ))}
          </ul>
          <p>
            Część tych dostawców ma serwery w USA. Przekazanie danych poza Europejski Obszar Gospodarczy odbywa się na podstawie standardowych klauzul umownych
            zatwierdzonych przez Komisję Europejską, zawartych w umowach powierzenia tych dostawców.
          </p>
          <p>Nie sprzedajemy danych i nie udostępniamy ich w celach marketingowych.</p>
        </Section>

        <Section title="5. Jak chronimy dane">
          <ul className="list-disc space-y-1 pl-5">
            <li>Baza danych jest zamknięta dla internetu: dostęp ma tylko serwer aplikacji, a każda tabela ma włączone zabezpieczenie na poziomie wierszy.</li>
            <li>Każde żądanie wymaga zalogowania, a serwer sprawdza, czy użytkownik ma dostęp do danej firmy i uprawnienia w swojej roli.</li>
            <li>Połączenia są szyfrowane (HTTPS), hasła przechowujemy wyłącznie jako skróty, pliki w prywatnym magazynie.</li>
            <li>Regularnie przeprowadzamy przegląd bezpieczeństwa aplikacji.</li>
          </ul>
        </Section>

        <Section title="6. Jak długo przechowujemy dane">
          <p>
            Dane konta przechowujemy przez czas korzystania z aplikacji. Dokumenty księgowe przechowujemy przez okres wymagany przepisami podatkowymi i ustawą o rachunkowości
            (co do zasady 5 lat od końca roku, w którym upłynął termin płatności podatku), chyba że firma wcześniej usunie dane lub zakończy umowę.
          </p>
        </Section>

        <Section title="7. Twoje prawa">
          <p>
            Masz prawo dostępu do danych, ich sprostowania, usunięcia, ograniczenia przetwarzania, przeniesienia oraz sprzeciwu.
            Masz też prawo wnieść skargę do Prezesa Urzędu Ochrony Danych Osobowych (ul. Stawki 2, 00-193 Warszawa, uodo.gov.pl).
            Jeśli Twoje dane wprowadziła firma (np. Twój pracodawca lub kontrahent), z wnioskiem możesz zwrócić się do tej firmy albo do nas, a my go przekażemy.
          </p>
        </Section>

        <Section title="8. Pliki cookies">
          <p>Używamy wyłącznie plików cookies niezbędnych do działania aplikacji, dlatego nie prosimy o zgodę na ich zapisanie:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li><strong>sk_session</strong>: utrzymanie zalogowania (szyfrowane, niedostępne dla skryptów), do wylogowania lub wygaśnięcia sesji.</li>
            <li><strong>msk_lang</strong>: wybrany język interfejsu, do roku.</li>
            <li><strong>sidebar_state</strong>: zwinięte lub rozwinięte menu, do tygodnia.</li>
          </ul>
          <p>Statystyki odwiedzin (Vercel Web Analytics) zbieramy bez plików cookies i bez identyfikowania osób. Nie używamy cookies reklamowych ani śledzących.</p>
        </Section>

        <Section title="9. Zmiany polityki">
          <p>Gdy zmienimy tę politykę, po zalogowaniu poprosimy o ponowną akceptację. Datę i wersję akceptacji zapisujemy w naszej bazie danych.</p>
        </Section>
      </article>
    </main>
  )
}
