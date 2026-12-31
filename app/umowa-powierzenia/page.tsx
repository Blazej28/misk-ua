import type { Metadata } from 'next'
import Link from 'next/link'
import { LegalPage, LegalSection as S } from '@/components/legal/legal-page'
import { COMPANY } from '@/lib/company/info'
import { PRIVACY_POLICY_VERSION, PRIVACY_PROCESSORS, privacyController } from '@/lib/privacy/policy'

export const metadata: Metadata = {
  title: 'Umowa powierzenia przetwarzania danych – Moja Super Księgowa',
  description:
    'Umowa powierzenia przetwarzania danych osobowych (art. 28 RODO) dla firm i biur korzystających z programu MiSKa.',
}

export const dynamic = 'force-static'

export default function DpaPage() {
  const email = privacyController().email || 'kontakt@mojasuperksiegowa.pl'
  const mail = (
    <a className="text-primary underline" href={`mailto:${email}`}>
      {email}
    </a>
  )
  return (
    <LegalPage title="Umowa powierzenia przetwarzania danych osobowych" version={PRIVACY_POLICY_VERSION}>
      <S title="§ 1. Strony i zawarcie umowy">
        <p>
          Umowa zostaje zawarta między Klientem korzystającym z programu MiSKa (dalej: Administrator) a {COMPANY.name},{' '}
          {COMPANY.address}, KRS {COMPANY.krs}, NIP {COMPANY.nip} (dalej: Przetwarzający), na podstawie art. 28 ust. 3
          rozporządzenia Parlamentu Europejskiego i Rady (UE) 2016/679 (RODO).
        </p>
        <p>
          Umowa jest częścią{' '}
          <Link href="/regulamin" className="text-primary underline">
            regulaminu
          </Link>
          . Zostaje zawarta w chwili rejestracji firmy w Serwisie i akceptacji regulaminu, na czas korzystania z
          Serwisu. Na prośbę Administratora przesyłamy ją także jako dokument do podpisu.
        </p>
      </S>

      <S title="§ 2. Przedmiot, cel i charakter przetwarzania">
        <p>
          Administrator powierza Przetwarzającemu przetwarzanie danych osobowych wyłącznie w celu świadczenia usług
          Serwisu: przechowywania dokumentów, prowadzenia ewidencji i ksiąg, wystawiania i przyjmowania faktur (w tym
          elektronicznych), obsługi kadr i płac, odczytu dokumentów przez AI oraz współpracy z księgową. Przetwarzanie
          obejmuje zbieranie, przechowywanie, porządkowanie, odczyt, wyszukiwanie, przesyłanie na polecenie
          Administratora i usuwanie danych.
        </p>
      </S>

      <S title="§ 3. Rodzaj danych i kategorie osób">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>Kontrahenci, ich pracownicy i pełnomocnicy</strong>: imię i nazwisko, firma, NIP, adres, e-mail,
            telefon, numer rachunku, dane z faktur i płatności.
          </li>
          <li>
            <strong>Pracownicy i współpracownicy Administratora</strong>: dane identyfikacyjne (w tym PESEL), adres,
            dane z umów, wynagrodzenia, ewidencji czasu pracy, urlopów i nieobecności, w tym informacje o zwolnieniach
            lekarskich, badaniach i niepełnosprawności w zakresie wymaganym przez prawo pracy i ubezpieczeń społecznych,
            a przy cudzoziemcach dane dokumentów pobytu i pracy.
          </li>
          <li>
            <strong>Użytkownicy kont Administratora</strong>: imię i nazwisko, e-mail, telefon, rola i historia działań
            w Serwisie.
          </li>
          <li>
            <strong>Klienci Administratora</strong> (gdy korzysta z wizyt, przechowalni, historii pojazdów, przesyłek,
            sklepów lub wiadomości): imię i nazwisko, telefon, e-mail, adres, pojazd, zdjęcia, zamówienia i treść
            wiadomości.
          </li>
          <li>
            <strong>Klienci biura rachunkowego i ich beneficjenci rzeczywiści</strong> (AML): dane identyfikacyjne,
            seria i numer dokumentu tożsamości, ocena ryzyka.
          </li>
          <li>
            <strong>Inne osoby</strong>, których dane znajdują się w dokumentach wprowadzonych przez Administratora (np.
            wyciągi bankowe, umowy, protokoły).
          </li>
        </ul>
      </S>

      <S title="§ 4. Obowiązki Przetwarzającego">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Przetwarza dane wyłącznie na udokumentowane polecenie Administratora. Poleceniem jest w szczególności
            korzystanie z funkcji Serwisu przez Użytkowników Administratora.
          </li>
          <li>Nie wykorzystuje danych do własnych celów, nie sprzedaje ich i nie używa do trenowania modeli AI.</li>
          <li>Dopuszcza do danych tylko osoby upoważnione, zobowiązane do zachowania tajemnicy.</li>
          <li>
            Osoby z obsługi Przetwarzającego (administratorzy Serwisu) mają wgląd w dane Administratora, w tym w faktury
            z KSeF, tylko w celach z § 10a regulaminu: pomoc techniczna na zgłoszenie, usunięcie awarii, bezpieczeństwo
            Serwisu, obowiązek prawny. Wgląd odbywa się w niezbędnym zakresie, a zmianę danych obsługa wprowadza tylko
            na polecenie Administratora i po podaniu powodu. Każde wejście w dane firmy jest zapisywane w dzienniku
            dostępu (kto, kiedy, w jakim celu), który Administrator widzi w Serwisie i z którego może otrzymać
            informację na żądanie. Pytania zadane MiSce i jej odpowiedzi obsługa sprawdza w osobnym panelu kontroli
            jakości; ich przeglądanie nie jest zapisywane w dzienniku dostępu firmy.
          </li>
          <li>
            Stosuje środki bezpieczeństwa z art. 32 RODO, opisane w polityce prywatności: szyfrowanie połączeń,
            zamkniętą bazę danych, kontrolę dostępu według ról, codzienne kopie zapasowe bazy danych i regularne
            przeglądy bezpieczeństwa.
          </li>
          <li>
            Pomaga Administratorowi w realizacji praw osób, których dane dotyczą, oraz w wypełnianiu obowiązków z art.
            32–36 RODO, w zakresie wynikającym z charakteru usługi.
          </li>
          <li>
            Informuje Administratora niezwłocznie, jeśli polecenie jego zdaniem narusza przepisy o ochronie danych.
          </li>
        </ul>
      </S>

      <S title="§ 5. Dalsze powierzenie (podprzetwarzający)">
        <p>
          Administrator udziela ogólnej zgody na korzystanie z następujących podmiotów przetwarzających dane na rzecz
          Przetwarzającego:
        </p>
        <ul className="list-disc space-y-1 pl-5">
          {PRIVACY_PROCESSORS.map(p => (
            <li key={p.name}>
              <strong>{p.name}</strong>: {p.purpose} ({p.where}).
            </li>
          ))}
        </ul>
        <p>
          Przetwarzający nakłada na nie te same obowiązki ochrony danych i odpowiada za ich działania jak za własne. O
          zamiarze dodania lub zmiany podmiotu informuje w Serwisie lub e-mailem z co najmniej 14-dniowym wyprzedzeniem.
          Administrator może w tym czasie zgłosić sprzeciw, a jeśli strony nie dojdą do porozumienia, rozwiązać umowę.
        </p>
        <p>
          Gdy Administrator sam połączy rachunek bankowy w Serwisie (Open Banking), dane rachunku pobiera Enable Banking
          Oy (Finlandia), licencjonowany dostawca usługi dostępu do informacji o rachunku (PSD2). Spółka ta działa na
          podstawie własnego zezwolenia i zgody udzielonej przez Administratora w banku, a nie jako podmiot
          przetwarzający na rzecz Przetwarzającego. Administrator może tę zgodę w każdej chwili odwołać.
        </p>
        <p>
          Przekazanie danych poza Europejski Obszar Gospodarczy odbywa się wyłącznie na podstawie standardowych klauzul
          umownych zatwierdzonych przez Komisję Europejską lub innej podstawy z rozdziału V RODO. Ministerstwo Finansów
          (KSeF), GUS i CEIDG otrzymują dane jako odrębni administratorzy, na polecenie Administratora.
        </p>
      </S>

      <S title="§ 6. Naruszenia ochrony danych">
        <p>
          Przetwarzający zgłasza Administratorowi naruszenie ochrony danych bez zbędnej zwłoki, nie później niż w ciągu
          36 godzin od jego stwierdzenia, z opisem charakteru naruszenia, jego możliwych skutków i podjętych działań,
          tak aby Administrator mógł dochować 72-godzinnego terminu z art. 33 RODO.
        </p>
      </S>

      <S title="§ 7. Kontrola">
        <p>
          Przetwarzający udostępnia Administratorowi informacje potrzebne do wykazania przestrzegania art. 28 RODO i
          umożliwia audyt, o którym Administrator zawiadomi co najmniej 14 dni wcześniej. Audyt odbywa się w dni
          robocze, nie częściej niż raz w roku, chyba że doszło do naruszenia, i nie może narażać danych innych
          klientów.
        </p>
      </S>

      <S title="§ 8. Biura rachunkowe">
        <p>
          Jeśli z Serwisu korzysta biuro rachunkowe w imieniu swoich klientów, biuro działa wobec nich jako podmiot
          przetwarzający, a Przetwarzający jako dalszy podmiot przetwarzający. Biuro odpowiada za posiadanie zgody
          swoich klientów na dalsze powierzenie. Postanowienia tej umowy stosuje się odpowiednio.
        </p>
      </S>

      <S title="§ 9. Zakończenie umowy">
        <p>
          Po zakończeniu korzystania z Serwisu Przetwarzający, według wyboru Administratora, zwraca dane (eksport
          dokumentów i zestawień) lub je usuwa, w ciągu 30 dni od zgłoszenia tego wyboru, chyba że prawo wymaga dalszego
          przechowywania. Jeśli Administrator nie zgłosi wyboru, Przetwarzający przechowuje dane do czasu zgłoszenia,
          najwyżej 5 lat od końca ostatniego opłaconego okresu, a potem je usuwa. Kopie zapasowe są nadpisywane w
          zwykłym cyklu, nie dłuższym niż 90 dni.
        </p>
      </S>

      <S title="§ 10. Postanowienia końcowe">
        <p>
          W sprawach nieuregulowanych stosuje się RODO, przepisy polskie i regulamin Serwisu. W razie sprzeczności z
          regulaminem w zakresie ochrony danych pierwszeństwo ma ta umowa. Kontakt w sprawach umowy: {mail}.
        </p>
      </S>
    </LegalPage>
  )
}
