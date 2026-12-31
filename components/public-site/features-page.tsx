import Link from 'next/link'
import { COMPANY } from '@/lib/company/info'
import s from '@/components/public-site/site.module.css'
import f from '@/components/public-site/features.module.css'
import { siteFonts } from '@/components/public-site/fonts'
import { FeaturesCopyButton } from '@/components/public-site/features-copy'
import { SiteHeader } from '@/components/public-site/site-header'
import {
  FEATURES_PATHS,
  forAudience,
  isRecent,
  type FeatureGroup,
  type FeaturesAudience,
  type FeaturesContent,
  type FeaturesHero,
} from '@/lib/marketing/features-types'

/** Polska wersja strony tłumaczy się po wyborze języka w menu; SK i UA mają własne teksty. */
function noI18n(lang: string) {
  return lang === 'pl' ? {} : { 'data-no-i18n': true }
}

/**
 * Publiczne strony „Funkcje”: /funkcje (wybór), /funkcje/dla-ksiegowych i /funkcje/dla-firm (osobne linki do wysyłania).
 * Wspólne dla PL, SK i UA – teksty są w lib/marketing/features.ts.
 */

export type FeaturesView = 'index' | 'ksiegowa' | 'klient'

/** Tekst z wyróżnieniami: fragment w **gwiazdkach** jest pogrubiony i podkreślony kolorem (jak w Markdown). */
function Marked({ text }: { text: string }) {
  const parts = text.split('**')
  return (
    <>
      {parts.map((t, i) =>
        i % 2 ? (
          <strong key={i} className={f.mark}>
            {t}
          </strong>
        ) : (
          t
        ),
      )}
    </>
  )
}

function Groups({
  groups,
  where,
  today,
  newLabel,
}: {
  groups: FeatureGroup[]
  where: string
  today?: string
  newLabel?: string
}) {
  return (
    <div className={f.groups}>
      {groups.map(g => (
        <article key={g.id} id={g.id} className={`${f.group} ${g.items.length > 6 ? f.groupWide : ''}`}>
          <h3>{g.title}</h3>
          {g.lead && <p>{g.lead}</p>}
          <ul className={f.items}>
            {g.items.map(i => (
              <li key={i.name}>
                <b>{i.name}</b>
                {newLabel && today && isRecent(i.added, today) && <span className={f.badge}>{newLabel}</span>} –{' '}
                <Marked text={i.text} />
                {i.where && (
                  <span className={f.where}>
                    {where}: {i.where}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </article>
      ))}
    </div>
  )
}

/** Ile dni z nowościami pokazujemy od razu; starsze są pod „Starsze nowości”. */
const NEWS_OPEN_DAYS = 4

function dateFormat(lang: string) {
  return new Intl.DateTimeFormat(lang === 'ua' ? 'uk' : lang, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/** „Nowości” – co zrobiliśmy ostatnio, pogrupowane po dniach (lib/marketing/features.ts → news). */
function News({ c, audience }: { c: FeaturesContent; audience: FeaturesAudience }) {
  const n = c.news
  if (!n) return null
  const items = n.items.filter(i => forAudience(i.for, audience)).sort((a, b) => b.date.localeCompare(a.date))
  if (!items.length) return null
  const days = [...new Set(items.map(i => i.date))]
  const fmt = dateFormat(c.lang)
  const day = (d: string) => (
    <div key={d} className={f.newsDay}>
      <h3 className={f.newsDate}>
        <time dateTime={d}>{fmt.format(new Date(d))}</time>
      </h3>
      <ul className={f.items}>
        {items
          .filter(i => i.date === d)
          .map(i => (
            <li key={i.name}>
              <b>{i.name}</b>
              {audience !== 'klient' && c.tags && (
                <span className={`${f.tag} ${i.for === 'biuro' ? f.tagOffice : ''}`}>{c.tags[i.for]}</span>
              )}{' '}
              – <Marked text={i.text} />
              {i.where && (
                <span className={f.where}>
                  {c.textVersion.whereLabel}: {i.where}
                </span>
              )}
            </li>
          ))}
      </ul>
    </div>
  )
  return (
    <section className={s.section} id="nowosci" aria-labelledby="news-heading">
      <div className={s.wrap}>
        <div className={s.head}>
          <div>
            <p className={s.label} style={{ marginBottom: 14 }}>
              {n.label}
            </p>
            <h2 id="news-heading">{n.title}</h2>
          </div>
          <p>{n.lead}</p>
        </div>
        <div className={f.news}>
          {days.slice(0, NEWS_OPEN_DAYS).map(day)}
          {days.length > NEWS_OPEN_DAYS && (
            <details className={f.newsMore}>
              <summary>{c.tags?.more ?? '…'}</summary>
              <div className={f.news}>{days.slice(NEWS_OPEN_DAYS).map(day)}</div>
            </details>
          )}
        </div>
      </div>
    </section>
  )
}

/** „Co planujemy” – funkcje w przygotowaniu (lib/marketing/features.ts → roadmap). */
function Roadmap({ c, audience }: { c: FeaturesContent; audience: FeaturesAudience }) {
  const r = c.roadmap
  if (!r) return null
  const items = r.items.filter(i => forAudience(i.for, audience))
  if (!items.length) return null
  return (
    <section className={`${s.section} ${s.sectionAlt}`} id="plany" aria-labelledby="roadmap-heading">
      <div className={s.wrap}>
        <div className={s.head}>
          <div>
            <p className={s.label} style={{ marginBottom: 14 }}>
              {r.label}
            </p>
            <h2 id="roadmap-heading">{r.title}</h2>
          </div>
          <p>{r.lead}</p>
        </div>
        <div className={f.groups}>
          <article className={`${f.group} ${f.groupWide}`}>
            <ul className={f.items}>
              {items.map(i => (
                <li key={i.name}>
                  <b>{i.name}</b>
                  {audience !== 'klient' && c.tags && (
                    <span className={`${f.tag} ${i.for === 'biuro' ? f.tagOffice : ''}`}>{c.tags[i.for]}</span>
                  )}
                  {i.when && <span className={f.when}>{i.when}</span>} – <Marked text={i.text} />
                </li>
              ))}
            </ul>
          </article>
        </div>
      </div>
    </section>
  )
}

function Hero({ h, children, updated }: { h: FeaturesHero; children?: React.ReactNode; updated: string }) {
  return (
    <section className={s.hero} aria-labelledby="hero-heading">
      <div className={s.wrap}>
        <p className={s.label}>{h.label}</p>
        <h1 id="hero-heading">
          {h.title} <em>{h.titleEm}</em>
        </h1>
        <p className={s.lead}>{h.lead}</p>
        {children && <div className={s.actions}>{children}</div>}
        <p className={f.updated}>{updated}</p>
      </div>
    </section>
  )
}

export function FeaturesPage({ c, view }: { c: FeaturesContent; view: FeaturesView }) {
  const a = c.accountant
  const t = c.textVersion
  const p = c.pages
  const updated = `${c.updatedLabel}: ${c.updated}`
  /** Na razie jedna strona z obiema częściami (życzenie użytkownika 7.12.2026); podstrony zostają na później. */
  const one = FEATURES_PATHS.onePage && view === 'index'
  const showAccountant = view === 'ksiegowa' || one
  const showClient = view !== 'index' || one
  const copyAudience = view === 'ksiegowa' ? 'ksiegowa' : view === 'klient' ? 'klient' : null
  const audience: FeaturesAudience = copyAudience ?? 'wszystko'

  return (
    <div className={`${s.page} ${siteFonts}`} lang={c.lang} {...noI18n(c.lang)}>
      <SiteHeader className={f.noPrint} />

      <main>
        {one && (
          <Hero h={c.hero} updated={updated}>
            <a href="#oszczednosc" className={s.btn}>
              {c.hero.ctaAccountant}
            </a>
            <a href={`#${FEATURES_PATHS.anchor.functions}`} className={`${s.btn} ${s.btnLine}`}>
              {c.hero.ctaClient}
            </a>
            <a href="#tekst" className={`${s.btn} ${s.btnLine}`}>
              {c.hero.ctaText}
            </a>
          </Hero>
        )}
        {view === 'index' && !one && (
          <Hero h={c.hero} updated={updated}>
            <Link href={FEATURES_PATHS.ksiegowa} className={s.btn}>
              {p.accountantCard.cta}
            </Link>
            <Link href={FEATURES_PATHS.klient} className={`${s.btn} ${s.btnLine}`}>
              {p.clientCard.cta}
            </Link>
          </Hero>
        )}
        {view === 'ksiegowa' && (
          <Hero h={p.accountant.hero} updated={updated}>
            <a href="#oszczednosc" className={s.btn}>
              {c.hero.ctaAccountant}
            </a>
            <a href="#moduly-klientow" className={`${s.btn} ${s.btnLine}`}>
              {p.clientsTitle}
            </a>
            <a href="#tekst" className={`${s.btn} ${s.btnLine}`}>
              {c.hero.ctaText}
            </a>
          </Hero>
        )}
        {view === 'klient' && (
          <Hero h={p.client.hero} updated={updated}>
            <a href="#funkcje" className={s.btn}>
              {c.hero.ctaClient}
            </a>
            <a href="#tekst" className={`${s.btn} ${s.btnLine}`}>
              {c.hero.ctaText}
            </a>
          </Hero>
        )}

        {view !== 'klient' && (
          <section className={s.strip} aria-label={c.nav.accountant}>
            <div className={s.wrap}>
              <div className={f.highlights}>
                {c.highlights.map(h => (
                  <div key={h.label} className={f.highlight}>
                    <strong>{h.value}</strong>
                    <span>{h.label}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {view === 'index' && (
          <section className={s.section} aria-label={c.nav.all}>
            <div className={s.wrap}>
              <div className={f.cards}>
                {[
                  { card: p.accountantCard, href: FEATURES_PATHS.ksiegowa },
                  { card: p.clientCard, href: FEATURES_PATHS.klient },
                ].map(({ card, href }) => (
                  <Link key={href} href={href} className={f.card}>
                    <p className={s.label}>{card.label}</p>
                    <h2>{card.title}</h2>
                    <p>{card.text}</p>
                    <span className={f.cardCta}>{card.cta}</span>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        )}

        <News c={c} audience={audience} />

        {showAccountant && (
          <section className={s.section} id="oszczednosc" aria-labelledby="acc-heading">
            <div className={s.wrap}>
              <div className={s.head}>
                <div>
                  <p className={s.label} style={{ marginBottom: 14 }}>
                    {a.label}
                  </p>
                  <h2 id="acc-heading">{a.title}</h2>
                </div>
                <p>{a.lead}</p>
              </div>

              <h3 className={f.sub}>{a.savingsTitle}</h3>
              <div className={f.tableWrap}>
                <table className={f.table}>
                  <thead>
                    <tr>
                      {a.savingsHead.map(h => (
                        <th key={h} scope="col">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {a.savings.map(r => (
                      <tr key={r.firm + r.docs}>
                        <td>{r.firm}</td>
                        <td className={f.num}>{r.docs}</td>
                        <td className={f.num}>{r.office}</td>
                        <td className={f.num}>{r.misk}</td>
                        <td className={f.good}>{r.saved}</td>
                        <td className={f.good}>{r.pct}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className={f.note}>{a.savingsNote}</p>

              <h3 className={f.sub}>{a.breakdownTitle}</h3>
              <div className={f.tableWrap}>
                <table className={f.table}>
                  <thead>
                    <tr>
                      {a.breakdownHead.map(h => (
                        <th key={h} scope="col">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {a.breakdown.map(r => (
                      <tr key={r.task}>
                        <td>{r.task}</td>
                        <td className={f.num}>{r.office}</td>
                        <td className={f.good}>{r.misk}</td>
                        <td>{r.how}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className={f.note}>{a.disclaimer}</p>

              <h3 className={f.sub}>{a.featuresTitle}</h3>
              <Groups groups={a.groups} where={t.whereLabel} today={c.today} newLabel={c.tags?.new} />
            </div>
          </section>
        )}

        {showClient && (
          <section
            className={`${s.section} ${s.sectionAlt}`}
            id={view === 'ksiegowa' ? 'moduly-klientow' : 'funkcje'}
            aria-labelledby="client-heading"
          >
            <div className={s.wrap}>
              <div className={s.head}>
                <div>
                  <p className={s.label} style={{ marginBottom: 14 }}>
                    {c.client.label}
                  </p>
                  <h2 id="client-heading">{view === 'ksiegowa' ? p.clientsTitle : c.client.title}</h2>
                </div>
                <p>{view === 'ksiegowa' ? p.clientsLead : c.client.lead}</p>
              </div>
              <Groups groups={c.client.groups} where={t.whereLabel} today={c.today} newLabel={c.tags?.new} />
            </div>
          </section>
        )}

        <Roadmap c={c} audience={audience} />

        {showClient && c.upcoming && c.upcoming.items.length > 0 && (
          <section className={s.section} id="wkrotce" aria-labelledby="upcoming-heading">
            <div className={s.wrap}>
              <div className={s.head}>
                <div>
                  <p className={s.label} style={{ marginBottom: 14 }}>
                    {c.upcoming.label}
                  </p>
                  <h2 id="upcoming-heading">{c.upcoming.title}</h2>
                </div>
                <p>{c.upcoming.lead}</p>
              </div>
              <Groups
                groups={[{ id: 'wkrotce-lista', title: c.upcoming.label, items: c.upcoming.items }]}
                where={t.whereLabel}
                today={c.today}
                newLabel={c.tags?.new}
              />
            </div>
          </section>
        )}

        <section className={`${s.section} ${s.sectionAlt}`} id="tekst" aria-labelledby="text-heading">
          <div className={s.wrap}>
            <div className={s.head}>
              <h2 id="text-heading">{t.title}</h2>
              <p>{t.lead}</p>
            </div>
            <div className={f.textBox}>
              {copyAudience !== 'klient' && (
                <FeaturesCopyButton
                  audience="ksiegowa"
                  label={t.copyAccountant}
                  copied={t.copied}
                  error={t.copyError}
                  className={s.btn}
                />
              )}
              {copyAudience !== 'ksiegowa' && (
                <FeaturesCopyButton
                  audience="klient"
                  label={t.copyClient}
                  copied={t.copied}
                  error={t.copyError}
                  className={copyAudience === 'klient' ? s.btn : `${s.btn} ${s.btnLine}`}
                />
              )}
              <a
                href={`/funktsii/tekst${copyAudience ? `?dla=${copyAudience}` : ''}`}
                target="_blank"
                rel="noopener"
                className={`${s.btn} ${s.btnLine}`}
              >
                {t.open}
              </a>
            </div>
          </div>
        </section>

        <section className={`${s.section} ${s.band} ${s.contact}`} id="kontakt" aria-labelledby="contact-heading">
          <div className={`${s.wrap} ${s.contactGrid}`}>
            <div>
              <h2 id="contact-heading">{c.contact.slogan}</h2>
              <p>
                {c.contact.title} {c.contact.lead}
              </p>
            </div>
            <div className={s.reach}>
              <a className={s.reachRow} href={`mailto:${c.contact.email}`}>
                <span>{c.contact.email}</span>
                <small>e-mail</small>
              </a>
              <Link className={s.reachRow} href="/register">
                <span>{c.contact.register} →</span>
              </Link>
              <Link className={s.reachRow} href="/demo">
                <span>{c.contact.demo} →</span>
              </Link>
              {c.lang === 'pl' && (
                <a className={s.reachRow} href={COMPANY.facebookUrl} target="_blank" rel="noopener">
                  <span>facebook.com/mojasuperksiegowa</span>
                  <small>Facebook</small>
                </a>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}
