import type { Metadata } from 'next'
import Link from 'next/link'
import { LegalPage, LegalSection as S } from '@/components/legal/legal-page'
import { COMPANY } from '@/lib/company/info'
import { PRIVACY_POLICY_VERSION, privacyController } from '@/lib/privacy/policy'

export const metadata: Metadata = {
  title: 'Regulamin – Moja Super Księgowa',
  description: 'Zasady korzystania z programu MiSKa (Moja Super Księgowa).',
}

export const dynamic = 'force-static'

export default function TermsPage() {
  const email = privacyController().email || 'kontakt@mojasuperksiegowa.pl'
  const mail = (
    <a className="text-primary underline" href={`mailto:${email}`}>
      {email}
    </a>
  )
  return (
    <LegalPage title="Regulamin świadczenia usług drogą elektroniczną" version={PRIVACY_POLICY_VERSION}>
      <S title="§ 1. Kto świadczy usługę">
        <p>
          Program MiSKa (Moja Super Księgowa), dostępny pod adresem mojasuperksiegowa.pl, prowadzi {COMPANY.name},{' '}
          {COMPANY.address}, wpisana do rejestru przedsiębiorców KRS pod numerem {COMPANY.krs}, NIP {COMPANY.nip}, REGON{' '}
          {COMPANY.regon} (dalej: Usługodawca). Kontakt: {mail}, tel. {COMPANY.phone}.
        </p>
        <p>
          Regulamin jest regulaminem, o którym mowa w art. 8 ustawy z dnia 18 lipca 2002 r. o świadczeniu usług drogą
          elektroniczną.
        </p>
      </S>

      <S title="§ 2. Pojęcia">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>Serwis</strong>: program MiSKa w przeglądarce i jako aplikacja instalowana na telefonie lub
            komputerze.
          </li>
          <li>
            <strong>Użytkownik</strong>: osoba, która ma konto w Serwisie (właściciel firmy, pracownik, księgowa, osoba
            prywatna).
          </li>
          <li>
            <strong>Klient</strong>: przedsiębiorca, biuro rachunkowe albo osoba prywatna, w imieniu którego założono w
            Serwisie firmę lub profil i który korzysta z usług.
          </li>
          <li>
            <strong>Konsument</strong>: osoba fizyczna korzystająca z Serwisu w celu niezwiązanym bezpośrednio z
            działalnością gospodarczą lub zawodową.
          </li>
          <li>
            <strong>Dane Klienta</strong>: dokumenty, faktury, dane kontrahentów, pracowników i inne informacje
            wprowadzone do Serwisu przez Klienta lub na jego rzecz.
          </li>
        </ul>
      </S>

      <S title="§ 3. Co oferuje Serwis">
        <ul className="list-disc space-y-1 pl-5">
          <li>prowadzenie konta i firmy w Serwisie, zapraszanie osób i nadawanie im uprawnień,</li>
          <li>
            wystawianie i przyjmowanie faktur, w tym przez Krajowy System e-Faktur (KSeF), oraz ewidencję kosztów,
            płatności i dokumentów,
          </li>
          <li>narzędzia księgowe, podatkowe i kadrowe oraz współpracę z księgową lub biurem rachunkowym,</li>
          <li>odczyt dokumentów i asystenta MiSKa opartych na sztucznej inteligencji (AI),</li>
          <li>czat informacyjny MiSKa na stronie dla osób niezalogowanych,</li>
          <li>inne moduły opisane na stronie Serwisu, w zakresie wybranego pakietu.</li>
        </ul>
      </S>

      <S title="§ 4. Wymagania techniczne">
        <p>
          Do korzystania z Serwisu potrzebne są: urządzenie z dostępem do internetu, aktualna przeglądarka (Chrome,
          Edge, Firefox, Safari) z włączoną obsługą JavaScript i plików cookies oraz aktywny adres e-mail. Do wysyłki
          faktur do KSeF potrzebne jest uprawnienie lub token KSeF Klienta.
        </p>
        <p>
          Zakazane jest dostarczanie przez Użytkownika treści o charakterze bezprawnym oraz działania, które utrudniają
          działanie Serwisu lub naruszają jego zabezpieczenia.
        </p>
      </S>

      <S title="§ 5. Konto i zawarcie umowy">
        <ul className="list-disc space-y-1 pl-5">
          <li>Umowa o świadczenie usług zostaje zawarta z chwilą założenia konta, na czas nieoznaczony.</li>
          <li>
            Użytkownik podaje prawdziwe dane i chroni swoje hasło. Nie udostępnia konta innym osobom: każda osoba
            powinna mieć własne konto.
          </li>
          <li>
            Osoba rejestrująca firmę oświadcza, że jest uprawniona do działania w jej imieniu. Właściciel firmy
            decyduje, kogo zaprasza i jakie uprawnienia nadaje, i odpowiada za te decyzje.
          </li>
          <li>Konta demonstracyjne służą do zapoznania się z Serwisem. Dane w nich mogą być okresowo usuwane.</li>
        </ul>
      </S>

      <S title="§ 6. Opłaty">
        <p>
          Założenie konta i podstawowe funkcje są bezpłatne. Funkcje płatne i ich ceny określa cennik na stronie Serwisu
          albo indywidualna oferta uzgodniona z Klientem. Ceny dla firm i biur podajemy netto, dla Konsumentów brutto.
          Za usługi płatne Usługodawca wystawia fakturę.
        </p>
        <p>
          O zmianie cen Usługodawca informuje co najmniej 30 dni wcześniej. Klient, który nie akceptuje nowych cen, może
          przed ich wejściem w życie rozwiązać umowę.
        </p>
      </S>

      <S title="§ 7. Sztuczna inteligencja i odpowiedzialność za rozliczenia">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            AI w Serwisie odczytuje dokumenty i podpowiada, ale nie podejmuje decyzji za Klienta. Wynik odczytu,
            dekretacji czy wyliczenia należy sprawdzić przed zatwierdzeniem.
          </li>
          <li>
            Serwis jest narzędziem. Nie jest usługą biura rachunkowego ani doradztwem podatkowym lub prawnym, chyba że
            Usługodawca zawrze z Klientem osobną umowę na takie usługi.
          </li>
          <li>
            Klient odpowiada za poprawność i kompletność wprowadzanych danych oraz za deklaracje i dokumenty wysyłane do
            urzędów. Księgowa lub biuro rachunkowe współpracujące z Klientem w Serwisie odpowiada wobec Klienta na
            podstawie łączącej ich umowy.
          </li>
        </ul>
      </S>

      <S title="§ 8. Dostępność Serwisu">
        <p>
          Usługodawca dba o ciągłe działanie Serwisu i codzienne kopie zapasowe bazy danych. Możliwe są krótkie przerwy
          techniczne, o dłuższych planowanych przerwach informujemy z wyprzedzeniem. Usługodawca nie odpowiada za
          niedostępność systemów zewnętrznych, w szczególności KSeF, rejestrów GUS i CEIDG oraz banków.
        </p>
      </S>

      <S title="§ 9. Odpowiedzialność">
        <p>
          Wobec Klientów będących przedsiębiorcami odpowiedzialność Usługodawcy ogranicza się do szkody rzeczywistej i
          do kwoty opłat zapłaconych przez Klienta za ostatnie 12 miesięcy. Ograniczenie nie dotyczy szkód wyrządzonych
          umyślnie ani Konsumentów i przedsiębiorców, o których mowa w § 12.
        </p>
      </S>

      <S title="§ 10. Dane osobowe">
        <p>
          Zasady przetwarzania danych opisuje{' '}
          <Link href="/polityka-prywatnosci" className="text-primary underline">
            polityka prywatności
          </Link>
          . Dane Klienta przetwarzamy w jego imieniu na podstawie{' '}
          <Link href="/umowa-powierzenia" className="text-primary underline">
            umowy powierzenia przetwarzania danych osobowych
          </Link>
          , która jest częścią tego regulaminu i zostaje zawarta z Klientem razem z umową o świadczenie usług.
        </p>
      </S>

      <S title="§ 10a. Dostęp obsługi Serwisu do danych Klienta">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Osoby z obsługi Usługodawcy (administratorzy Serwisu) mogą zajrzeć do danych i dokumentów Klienta, w tym do
            faktur pobranych z KSeF, wyłącznie w celu: pomocy technicznej na zgłoszenie Klienta lub jego księgowej,
            usunięcia awarii lub błędu, zapewnienia bezpieczeństwa Serwisu i wykrywania nadużyć albo wykonania obowiązku
            prawnego lub żądania uprawnionego organu.
          </li>
          <li>
            Dostęp mają tylko imiennie upoważnione osoby zobowiązane do zachowania poufności, w zakresie niezbędnym do
            danego celu. Obsługa nie zmienia, nie wysyła i nie usuwa dokumentów Klienta bez jego polecenia, a program
            wymaga wtedy podania powodu.
          </li>
          <li>
            Usługodawca nie przegląda danych Klienta w innych celach, w szczególności dla własnych analiz handlowych, i
            nie ujawnia ich innym Klientom ani biurom rachunkowym korzystającym z Serwisu.
          </li>
          <li>
            Każde wejście obsługi w dane firmy Klienta jest zapisywane w dzienniku dostępu (kto, kiedy i w jakim celu).
            Właściciel i administrator firmy widzą dziennik w Serwisie (Firma → Dostępy firmy → „Dziennik dostępu
            obsługi MiSK”) i mogą też poprosić o informację z niego, pisząc na adres {mail}. Dziennik nie obejmuje
            przeglądania pytań do MiSKi i jej odpowiedzi w panelu kontroli jakości.
          </li>
          <li>
            Usługodawca jest dostawcą programu, a nie biurem rachunkowym ani pełnomocnikiem Klienta w KSeF. Dostęp
            obsługi do danych odbywa się na zasadach tej części i{' '}
            <Link href="/umowa-powierzenia" className="text-primary underline">
              umowy powierzenia
            </Link>
            .
          </li>
        </ul>
      </S>

      <S title="§ 11. Reklamacje">
        <p>
          Reklamacje można składać e-mailem na adres {mail} albo przez Wiadomości w Serwisie. Prosimy o opis problemu i
          adres e-mail konta. Odpowiadamy w ciągu 14 dni od otrzymania reklamacji.
        </p>
      </S>

      <S title="§ 12. Konsumenci i przedsiębiorcy na prawach konsumenta">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Konsument może odstąpić od umowy zawartej na odległość w ciągu 14 dni od jej zawarcia, bez podania
            przyczyny, wysyłając oświadczenie na adres {mail}.
          </li>
          <li>
            Jeśli Konsument zażąda rozpoczęcia usługi płatnej przed upływem tego terminu i odstąpi od umowy, płaci za
            usługi wykonane do chwili odstąpienia.
          </li>
          <li>
            Konsument może skorzystać z pozasądowych sposobów rozpatrywania sporów, np. z pomocy miejskiego lub
            powiatowego rzecznika konsumentów albo Wojewódzkiego Inspektoratu Inspekcji Handlowej.
          </li>
          <li>
            Przepisy chroniące Konsumenta stosuje się też do osoby fizycznej prowadzącej jednoosobową działalność, gdy
            umowa nie ma dla niej charakteru zawodowego (art. 385⁵ Kodeksu cywilnego).
          </li>
        </ul>
      </S>

      <S title="§ 13. Rozwiązanie umowy">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Klient może w każdej chwili rozwiązać umowę i poprosić o usunięcie konta lub firmy, pisząc na {mail}. Opłaty
            za rozpoczęty okres rozliczeniowy nie podlegają zwrotowi, chyba że przepisy stanowią inaczej.
          </li>
          <li>
            Przed usunięciem Klient może pobrać swoje dokumenty i dane. Po rozwiązaniu umowy dane usuwamy lub zwracamy
            zgodnie z umową powierzenia.
          </li>
          <li>
            Usługodawca może rozwiązać umowę z 30-dniowym wypowiedzeniem, a w razie rażącego naruszenia regulaminu ze
            skutkiem natychmiastowym.
          </li>
        </ul>
      </S>

      <S title="§ 14. Zmiany regulaminu i postanowienia końcowe">
        <p>
          O zmianie regulaminu informujemy w Serwisie co najmniej 14 dni przed jej wejściem w życie i prosimy o ponowną
          akceptację po zalogowaniu. Klient, który nie akceptuje zmian, może rozwiązać umowę.
        </p>
        <p>
          W sprawach nieuregulowanych stosuje się prawo polskie. Spory z Klientami będącymi przedsiębiorcami rozstrzyga
          sąd właściwy dla siedziby Usługodawcy. Regulamin nie ogranicza praw Konsumentów wynikających z przepisów.
        </p>
      </S>
    </LegalPage>
  )
}
