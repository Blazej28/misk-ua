import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { VisitorChatWidget } from '@/components/visitor-chat/visitor-chat-widget'
import { COMPANY } from '@/lib/company/info'
import s from '@/components/public-site/site.module.css'
import { PhoneActions } from '@/components/public-site/phone-actions'
import { siteFonts } from '@/components/public-site/fonts'
import { FEATURES } from '@/lib/marketing/features'
import { LanguageSwitcher } from '@/components/language-switcher'
import { SiteThemeToggle } from '@/components/public-site/site-header'

/** 5 najnowszych nazw z NEWS (lib/marketing/features.ts) – strona „O nas” aktualizuje się sama przy każdym wdrożeniu. */
const RECENT = [...(FEATURES.news?.items ?? [])]
  .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
  .slice(0, 5)
  .map(n => n.name)

export const metadata: Metadata = {
  title: 'O nas – V TASK sp. z o.o. | Moja Super Księgowa',
  description:
    'MiSKa tworzy V TASK sp. z o.o. z Katowic, software house: aplikacje webowe i mobilne, eCommerce, systemy CRM i rozwiązania AI. Pytania i wdrożenia: 731 282 923.',
}

export const dynamic = 'force-static'

const SERVICES = [
  {
    label: 'Web',
    title: 'Aplikacje webowe',
    text: 'Platformy, portale klienta, panele administracyjne i narzędzia wewnętrzne skrojone pod Twoje procesy.',
    stack: 'React · Next.js · Node.js · Java',
  },
  {
    label: 'Mobile',
    title: 'Aplikacje mobilne',
    text: 'Aplikacje na iOS i Android z jednego kodu, zintegrowane z Twoim backendem i systemami.',
    stack: 'React Native · Flutter',
  },
  {
    label: 'Sprzedaż',
    title: 'Sklepy eCommerce',
    text: 'Sklepy internetowe z integracją płatności, magazynu, kurierów i marketplace’ów.',
    stack: 'Shopify · WooCommerce · headless',
  },
  {
    label: 'Wizerunek',
    title: 'Strony internetowe',
    text: 'Szybkie, czytelne strony firmowe z dobrym SEO i panelem do samodzielnej edycji treści.',
    stack: 'Astro · WordPress · CMS',
  },
  {
    label: 'Procesy',
    title: 'Systemy CRM',
    text: 'CRM dopasowany do Twojej sprzedaży: lejki, oferty, automatyczne przypomnienia i raporty.',
    stack: 'custom · HubSpot · Pipedrive',
  },
  {
    label: 'Rozwój',
    title: 'Utrzymanie i modernizacja',
    text: 'Przejmujemy istniejące systemy, robimy audyt kodu, aktualizujemy i rozwijamy je bez przestojów.',
    stack: 'audyt · migracje · chmura',
  },
]

const BOARD = [
  {
    name: 'Maritsa Mkrtchyan',
    role: 'Prezes Zarządu',
    photo: '/images/zespol/maritsa-mkrtchyan.jpeg',
    position: '57% 20%',
    bio: 'Wieloletnie doświadczenie w zarządzaniu operacyjnym i rozwoju biznesu w sektorze usług HR.',
    quote:
      'Odpowiada za rozwój firmy i długofalowe relacje z klientami: wskazuje, co usprawnić, i dobiera do tego technologię.',
  },
  {
    name: 'Błażej Dąbrowski',
    role: 'Członek Zarządu · Rozwój Biznesu i Partnerstw Strategicznych',
    photo: '/images/zespol/blazej-dabrowski.jpeg',
    position: '50% 30%',
    bio: 'Przedsiębiorca z wieloletnim doświadczeniem w budowaniu biznesów w różnych sektorach.',
    quote:
      'Odpowiada za relacje z klientami i partnerami, nowe możliwości współpracy i inicjowanie projektów technologicznych.',
  },
]

export default function AboutPage() {
  return (
    <div className={`${s.page} ${siteFonts}`}>
      <header className={s.header}>
        <div className={s.wrap}>
          <Link href="/welcome" className={s.logo} aria-label="Strona główna MiSKA">
            vtask<b>.</b>
          </Link>
          <nav className={s.nav} aria-label="Nawigacja">
            <a href="#uslugi" className={s.navHide}>
              Usługi
            </a>
            <a href="#produkty" className={s.navHide}>
              Produkty
            </a>
            <a href="#zespol" className={s.navHide}>
              Zespół
            </a>
            <Link href="/welcome" className={s.navHide}>
              MiSKA
            </Link>
            <a href="#kontakt" className={`${s.btn} ${s.btnSm}`}>
              Kontakt
            </a>
            {/* Wybór języka programu (ten sam co na logowaniu i w menu konta) */}
            <span className={s.navTools}>
              <LanguageSwitcher className={s.navLang} />
              <SiteThemeToggle />
            </span>
          </nav>
        </div>
      </header>

      <main>
        <section className={s.hero} aria-labelledby="hero-heading">
          <div className={`${s.wrap} ${s.heroGrid}`}>
            <div>
              <p className={s.label}>O nas · Software house · Katowice · projekty w całej Europie</p>
              <h1 id="hero-heading">
                Technologia, która <em>pracuje</em> na Twój biznes.
              </h1>
              <p className={s.lead}>
                {COMPANY.name} tworzy aplikacje webowe i mobilne, sklepy internetowe, systemy CRM i rozwiązania oparte
                na AI. Jesteśmy twórcami programu księgowego MiSKA, aplikacji vtask i serwisu z kolorowankami dla dzieci
                Fikumiku.
              </p>
              <div className={s.actions}>
                <a href={COMPANY.phoneHref} className={s.btn}>
                  Zadzwoń: 731 282 923 →
                </a>
                <a
                  href={COMPANY.whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`${s.btn} ${s.btnLine}`}
                >
                  Napisz na WhatsApp
                </a>
                <a href={COMPANY.appUrl} target="_blank" rel="noopener noreferrer" className={`${s.btn} ${s.btnLine}`}>
                  Zobacz vtask.app
                </a>
              </div>
            </div>

            <aside className={s.card} aria-label="Dane spółki">
              <div className={s.cardHead}>
                <span className={s.mono}>
                  <span className={s.dot} aria-hidden="true" />
                  spółka aktywna
                </span>
                <span className={`${s.mono} ${s.muted}`}>dane z KRS</span>
              </div>
              <ul className={s.facts}>
                <li>
                  <span>Nazwa</span>
                  <span>{COMPANY.name}</span>
                </li>
                {COMPANY.address && (
                  <li>
                    <span>Siedziba</span>
                    <span>{COMPANY.address}</span>
                  </li>
                )}
                {COMPANY.nip && (
                  <li>
                    <span>NIP</span>
                    <span>{COMPANY.nip}</span>
                  </li>
                )}
                {COMPANY.regon && (
                  <li>
                    <span>REGON</span>
                    <span>{COMPANY.regon}</span>
                  </li>
                )}
                {COMPANY.krs && (
                  <li>
                    <span>KRS</span>
                    <span>{COMPANY.krs}</span>
                  </li>
                )}
                <li>
                  <span>Telefon</span>
                  <span>
                    <a href={COMPANY.phoneHref}>{COMPANY.phone}</a> ·{' '}
                    <a href={COMPANY.whatsappHref} target="_blank" rel="noopener noreferrer">
                      WhatsApp
                    </a>
                  </span>
                </li>
              </ul>
              <div className={`${s.cardFoot} ${s.mono}`}>pytania o program i wdrożenia: pon.–pt. 8:00–16:00</div>
            </aside>
          </div>
        </section>

        <section className={s.strip} aria-label="Najważniejsze informacje">
          <div className={`${s.wrap} ${s.stripGrid}`}>
            <div className={s.fact}>
              <strong>Katowice</strong>
              <span>siedziba spółki, projekty w całej Europie</span>
            </div>
            <div className={s.fact}>
              <strong>3 produkty</strong>
              <span>
                Moja Super Księgowa (MiSK – Twój portfel biznesowy), vtask (praca tymczasowa) i Fikumiku (kolorowanki
                dla dzieci)
              </span>
            </div>
            <div className={s.fact}>
              <strong>PL · EN</strong>
              <span>pracujemy po polsku i angielsku</span>
            </div>
            <div className={s.fact}>
              <strong>
                <a href={COMPANY.phoneHref} className={s.plainLink}>
                  731 282 923
                </a>
              </strong>
              <span>
                pytania i wdrożenia · <a href={COMPANY.phoneHref}>zadzwoń</a> ·{' '}
                <a href={COMPANY.whatsappHref} target="_blank" rel="noopener noreferrer">
                  WhatsApp
                </a>
              </span>
            </div>
          </div>
        </section>

        <section className={s.section} id="uslugi" aria-labelledby="services-heading">
          <div className={s.wrap}>
            <div className={s.head}>
              <h2 id="services-heading">Czym się zajmujemy</h2>
              <p>
                Od strony internetowej po system, na którym działa cała firma. Każdy projekt prowadzimy od pomysłu do
                wdrożenia i dalszego rozwoju.
              </p>
            </div>

            <article className={s.pipeline} aria-labelledby="ai-heading">
              <div>
                <p className={s.label}>AI pipelines</p>
                <h3 id="ai-heading">AI, które wykonuje pracę, a nie tylko odpowiada na pytania</h3>
                <p>
                  Dokumenty, maile i zgłoszenia trafiają do pipeline’u, który odczytuje dane i zapisuje wynik w Twoim
                  systemie. Człowiek zatwierdza tylko wyjątki. Tak działa odczyt faktur w MiSKA.
                </p>
                <ul className={s.uses} aria-label="Przykładowe zastosowania">
                  <li>odczyt faktur i umów</li>
                  <li>chatbot na danych firmy</li>
                  <li>klasyfikacja zgłoszeń</li>
                  <li>agenci AI</li>
                  <li>raporty automatyczne</li>
                </ul>
              </div>
              <ol className={s.flow} aria-label="Jak działa AI pipeline">
                <li>
                  <div>
                    <strong>Dane wejściowe</strong>
                    <span>PDF, e-mail, formularz, skan</span>
                  </div>
                  <em>input</em>
                </li>
                <li>
                  <div>
                    <strong>Ekstrakcja i przygotowanie</strong>
                    <span>OCR, podział na fragmenty, czyszczenie</span>
                  </div>
                  <em>prep</em>
                </li>
                <li className={s.core}>
                  <div>
                    <strong>Model AI</strong>
                    <span>rozumie treść, wyciąga dane, klasyfikuje</span>
                  </div>
                  <em>LLM</em>
                </li>
                <li>
                  <div>
                    <strong>Walidacja</strong>
                    <span>reguły biznesowe i akceptacja człowieka</span>
                  </div>
                  <em>check</em>
                </li>
                <li>
                  <div>
                    <strong>Twój system</strong>
                    <span>CRM, ERP, księgowość</span>
                  </div>
                  <em>output</em>
                </li>
              </ol>
            </article>

            <div className={s.services}>
              {SERVICES.map(v => (
                <article key={v.title} className={s.svc}>
                  <p className={s.label}>{v.label}</p>
                  <h3>{v.title}</h3>
                  <p>{v.text}</p>
                  <p className={s.stack}>{v.stack}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className={`${s.section} ${s.band}`} id="produkty" aria-labelledby="product-heading">
          <div className={s.wrap}>
            <div className={s.head}>
              <div>
                <p className={s.label} style={{ marginBottom: 14 }}>
                  Nasz własny produkt
                </p>
                <h2 id="product-heading">vtask: praca tymczasowa na mapie, w kilka minut</h2>
              </div>
              <p>
                Marketplace, który łączy firmy szukające ludzi do pracy na dziś z osobami gotowymi ją podjąć: oferta na
                mapie, aplikowanie jednym kliknięciem, czat z firmą.
              </p>
            </div>

            <div className={s.productMain}>
              <ul className={s.features}>
                <li>
                  <strong>Oferty na mapie</strong>
                  <span>Wyszukiwanie po odległości i stawce.</span>
                </li>
                <li>
                  <strong>Logowanie kodem SMS</strong>
                  <span>Rejestracja w mniej niż minutę.</span>
                </li>
                <li>
                  <strong>Czat na żywo</strong>
                  <span>Rozmowa z firmą od razu po aplikowaniu.</span>
                </li>
                <li>
                  <strong>Płatności i KSeF</strong>
                  <span>Płatności online i automatyczne e-faktury.</span>
                </li>
              </ul>
              <div className={s.phoneWrap} aria-hidden="true">
                <div className={s.phone}>
                  <div className={s.screen}>
                    <div className={s.appBar}>
                      <i />
                      Oferty w pobliżu<span>≤ 5 km</span>
                    </div>
                    <span className={s.pin} style={{ left: '28%', top: '30%' }}>
                      32 грн/h
                    </span>
                    <span className={`${s.pin} ${s.pinHot}`} style={{ left: '70%', top: '41%' }}>
                      45 грн/h
                    </span>
                    <span className={s.pin} style={{ left: '38%', top: '62%' }}>
                      30 грн/h
                    </span>
                    <span className={s.pin} style={{ left: '80%', top: '22%' }}>
                      38 грн/h
                    </span>
                    <span className={s.me} />
                    <div className={s.sheet}>
                      <div className={s.sheetRow}>
                        <b>Kelner na wesele</b>
                        <span className={s.rate}>45 грн/h</span>
                      </div>
                      <small>Sobota 14:00–23:00 · 1,2 km od Ciebie</small>
                      <div className={s.apply}>Aplikuj</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <article className={s.miska} aria-labelledby="miska-heading">
              <div>
                <p className={s.label}>Program księgowy</p>
                <h3 id="miska-heading">MiSKA: Moja Interaktywna Super Księgowa AI</h3>
                <p>
                  Program księgowy online z asystentką AI MiSKą, który łączy firmę z jej księgową lub biurem
                  rachunkowym: faktury i KSeF, bank, dokumenty, księgowość, kadry i płace, Panel inwestora, Panel biura
                  z AML, kontakt przez WhatsApp. Dane polskiej wersji są w UE (Frankfurt).
                </p>
                {RECENT.length > 0 && (
                  <p>
                    <strong>Ostatnio dodaliśmy</strong> (stan na {FEATURES.updated}): {RECENT.join(' · ')}.{' '}
                    <Link href="/welcome#nowosci">Wszystkie nowości →</Link>
                  </p>
                )}
              </div>
              <div className={s.actions} style={{ marginTop: 0 }}>
                <Link href="/welcome" className={s.btn}>
                  Poznaj program →
                </Link>
                <Link href="/funktsii" className={`${s.btn} ${s.btnLine}`}>
                  Wszystkie funkcje
                </Link>
                <Link href="/welcome#cennik" className={`${s.btn} ${s.btnLine}`}>
                  Cennik
                </Link>
              </div>
            </article>

            <article className={s.miska} aria-labelledby="fikumiku-heading">
              <div>
                <p className={s.label}>Dla rodzin</p>
                <h3 id="fikumiku-heading">Fikumiku: kolorowanki, które rysuje Twoje dziecko</h3>
                <p>
                  Dziecko mówi, co chce pokolorować, a Fiku rysuje to w chwilę. Książeczki i bajki do druku, kolorowanki
                  ze zdjęć i activity booki z łamigłówkami.
                </p>
              </div>
              <div className={s.actions} style={{ marginTop: 0 }}>
                <a href="https://fikumiku.studio" target="_blank" rel="noopener" className={s.btn}>
                  Poznaj Fikumiku →
                </a>
              </div>
            </article>
          </div>
        </section>

        <section className={`${s.section} ${s.sectionAlt}`} id="zespol" aria-labelledby="team-heading">
          <div className={s.wrap}>
            <div className={s.head}>
              <h2 id="team-heading">Ludzie V TASK</h2>
              <p>
                Zarząd dba o relacje i cele biznesowe, zespół inżynierski o to, żeby technologia działała. Z jednymi i
                drugimi rozmawiasz bezpośrednio.
              </p>
            </div>
            <div className={s.board}>
              {BOARD.map(m => (
                <article key={m.name} className={s.leader}>
                  <figure>
                    <Image
                      src={m.photo}
                      alt={`${m.name}, ${m.role.split(' · ')[0]} ${COMPANY.name}`}
                      fill
                      sizes="(max-width: 720px) 100vw, 300px"
                      style={{ objectPosition: m.position }}
                    />
                  </figure>
                  <div className={s.leaderBody}>
                    <p className={s.label}>Zarząd</p>
                    <h3>{m.name}</h3>
                    <p className={s.role}>{m.role}</p>
                    <p>{m.bio}</p>
                    <p className={s.quote}>{m.quote}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className={`${s.section} ${s.band} ${s.contact}`} id="kontakt" aria-labelledby="contact-heading">
          <div className={`${s.wrap} ${s.contactGrid}`}>
            <div>
              <h2 id="contact-heading">
                Opowiedz nam, co <em>budujesz</em>.
              </h2>
              <p>
                Zadzwoń w sprawie MiSKA, wdrożenia albo własnego projektu. Możesz też zostawić kontakt w czacie MiSKA w
                prawym dolnym rogu.
              </p>
            </div>
            <div className={s.reach}>
              <div className={s.reachRow}>
                <a href={COMPANY.phoneHref} className={s.reachNumber}>
                  {COMPANY.phone}
                </a>
                <small>pytania i wdrożenia</small>
                <PhoneActions className={s.reachActions} />
              </div>
              <a className={s.reachRow} href={COMPANY.appUrl} target="_blank" rel="noopener noreferrer">
                <span>{COMPANY.appLabel}</span>
                <small>nasza aplikacja</small>
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className={s.footer}>
        <div className={s.wrap}>
          <div className={s.cols}>
            <div>
              <Link href="/welcome" className={s.logo}>
                vtask<b>.</b>
              </Link>
              <p className={s.tagline}>
                Aplikacje, eCommerce, CRM i AI dla firm w Polsce i Europie. Twórcy programu MiSKA.
              </p>
            </div>
            <div>
              <p className={s.label}>Spółka</p>
              <p className={s.legal}>
                {COMPANY.name}
                {COMPANY.address && (
                  <>
                    <br />
                    {COMPANY.address}
                  </>
                )}
                {COMPANY.nip && (
                  <>
                    <br />
                    NIP {COMPANY.nip}
                  </>
                )}
                {(COMPANY.regon || COMPANY.krs) && (
                  <>
                    <br />
                    {[COMPANY.regon && `REGON ${COMPANY.regon}`, COMPANY.krs && `KRS ${COMPANY.krs}`]
                      .filter(Boolean)
                      .join(' · ')}
                  </>
                )}
              </p>
            </div>
            <div>
              <p className={s.label}>Na skróty</p>
              <ul>
                <li>
                  <Link href="/welcome">MiSKa – strona główna</Link>
                </li>
                <li>
                  <Link href="/funktsii">Funkcje MiSKa</Link>
                </li>
                <li>
                  <Link href="/welcome#cennik">Cennik</Link>
                </li>
                <li>
                  <a href="https://fikumiku.studio" target="_blank" rel="noopener">
                    Fikumiku – kolorowanki dla dzieci
                  </a>
                </li>
                <li>
                  <Link href="/login">Zaloguj się</Link>
                </li>
                <li>
                  <Link href="/regulamin">Regulamin</Link>
                </li>
                <li>
                  <Link href="/polityka-prywatnosci">Polityka prywatności</Link>
                </li>
              </ul>
            </div>
          </div>
          <div className={s.bottom}>
            <span className={`${s.mono} ${s.muted}`}>© 2026 {COMPANY.name}</span>
            <span className={`${s.mono} ${s.muted}`}>PL · EN</span>
          </div>
        </div>
      </footer>
      <VisitorChatWidget />
    </div>
  )
}
