import Image from 'next/image'
import Link from 'next/link'
import s from '@/components/public-site/site.module.css'
import f from '@/components/public-site/features.module.css'
import { siteFonts } from '@/components/public-site/fonts'
import { FeaturesCopyButton } from '@/components/public-site/features-copy'
import { FEATURES_PATHS, featuresTextPath, type FeatureGroup, type FeaturesContent, type FeaturesHero } from '@/lib/marketing/features-types'

/**
 * Publiczne strony „Funkcje”: /funktsii (wybór), /funktsii/dlia-bukhhalteriv i /funktsii/dlia-firm (osobne linki do wysyłania; adresy w FEATURES_PATHS).
 * Wspólne dla PL, SK i UA – teksty są w lib/marketing/features.ts.
 */

export type FeaturesView = 'index' | 'ksiegowa' | 'klient'

/** Tekst z wyróżnieniami: fragment w **gwiazdkach** jest pogrubiony i podkreślony kolorem (jak w Markdown). */
function Marked({ text }: { text: string }) {
  const parts = text.split('**')
  return <>{parts.map((t, i) => (i % 2 ? <strong key={i} className={f.mark}>{t}</strong> : t))}</>
}

function Groups({ groups, where }: { groups: FeatureGroup[]; where: string }) {
  return (
    <div className={f.groups}>
      {groups.map(g => (
        <article key={g.id} id={g.id} className={`${f.group} ${g.items.length > 6 ? f.groupWide : ''}`}>
          <h3>{g.title}</h3>
          {g.lead && <p>{g.lead}</p>}
          <ul className={f.items}>
            {g.items.map(i => (
              <li key={i.name}>
                <b>{i.name}</b> – <Marked text={i.text} />
                {i.where && <span className={f.where}>{where}: {i.where}</span>}
              </li>
            ))}
          </ul>
        </article>
      ))}
    </div>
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

  return (
    <div className={`${s.page} ${siteFonts}`} lang={c.lang} data-no-i18n>
      <header className={`${s.header} ${f.noPrint}`}>
        <div className={s.wrap}>
          <Link href="/welcome" className={s.brand} aria-label={c.brand.home}>
            <span className={s.brandImg}>
              <Image src="/images/logo.webp" alt="" fill sizes="40px" style={{ objectFit: 'cover' }} />
            </span>
            <span className={s.brandText}>
              <small>{c.brand.small}</small>
              <b>{c.brand.big}</b>
            </span>
          </Link>
          <nav className={s.nav} aria-label="Menu">
            {view !== 'index' && <Link href={FEATURES_PATHS.index} className={s.navHide}>{c.nav.all}</Link>}
            {one && <a href="#oszczednosc" className={s.navHide}>{c.nav.accountant}</a>}
            {one && <a href={`#${FEATURES_PATHS.anchor.functions}`} className={s.navHide}>{c.nav.client}</a>}
            {!one && <Link href={FEATURES_PATHS.ksiegowa} className={s.navHide} aria-current={view === 'ksiegowa' ? 'page' : undefined}>{c.nav.accountant}</Link>}
            {!one && <Link href={FEATURES_PATHS.klient} className={s.navHide} aria-current={view === 'klient' ? 'page' : undefined}>{c.nav.client}</Link>}
            <a href="#tekst" className={s.navHide}>{c.nav.text}</a>
            <Link href="/login" className={s.navHide}>{c.nav.login}</Link>
            <Link href="/register" className={`${s.btn} ${s.btnSm}`}>{c.nav.register}</Link>
          </nav>
        </div>
      </header>

      <main>
        {one && (
          <Hero h={c.hero} updated={updated}>
            <a href="#oszczednosc" className={s.btn}>{c.hero.ctaAccountant}</a>
            <a href={`#${FEATURES_PATHS.anchor.functions}`} className={`${s.btn} ${s.btnLine}`}>{c.hero.ctaClient}</a>
            <a href="#tekst" className={`${s.btn} ${s.btnLine}`}>{c.hero.ctaText}</a>
          </Hero>
        )}
        {view === 'index' && !one && (
          <Hero h={c.hero} updated={updated}>
            <Link href={FEATURES_PATHS.ksiegowa} className={s.btn}>{p.accountantCard.cta}</Link>
            <Link href={FEATURES_PATHS.klient} className={`${s.btn} ${s.btnLine}`}>{p.clientCard.cta}</Link>
          </Hero>
        )}
        {view === 'ksiegowa' && (
          <Hero h={p.accountant.hero} updated={updated}>
            <a href="#oszczednosc" className={s.btn}>{c.hero.ctaAccountant}</a>
            <a href={`#${FEATURES_PATHS.anchor.clientModules}`} className={`${s.btn} ${s.btnLine}`}>{p.clientsTitle}</a>
            <a href="#tekst" className={`${s.btn} ${s.btnLine}`}>{c.hero.ctaText}</a>
          </Hero>
        )}
        {view === 'klient' && (
          <Hero h={p.client.hero} updated={updated}>
            <a href={`#${FEATURES_PATHS.anchor.functions}`} className={s.btn}>{c.hero.ctaClient}</a>
            <a href="#tekst" className={`${s.btn} ${s.btnLine}`}>{c.hero.ctaText}</a>
          </Hero>
        )}

        {view !== 'klient' && (
          <section className={s.strip} aria-label={c.nav.accountant}>
            <div className={s.wrap}>
              <div className={f.highlights}>
                {c.highlights.map(h => (
                  <div key={h.label} className={f.highlight}><strong>{h.value}</strong><span>{h.label}</span></div>
                ))}
              </div>
            </div>
          </section>
        )}

        {view === 'index' && !one && (
          <section className={s.section} aria-label={c.nav.all}>
            <div className={s.wrap}>
              <div className={f.cards}>
                {[{ card: p.accountantCard, href: FEATURES_PATHS.ksiegowa }, { card: p.clientCard, href: FEATURES_PATHS.klient }].map(({ card, href }) => (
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

        {showAccountant && (
          <section className={s.section} id="oszczednosc" aria-labelledby="acc-heading">
            <div className={s.wrap}>
              <div className={s.head}>
                <div>
                  <p className={s.label} style={{ marginBottom: 14 }}>{a.label}</p>
                  <h2 id="acc-heading">{a.title}</h2>
                </div>
                <p>{a.lead}</p>
              </div>

              <h3 className={f.sub}>{a.savingsTitle}</h3>
              <div className={f.tableWrap}>
                <table className={f.table}>
                  <thead><tr>{a.savingsHead.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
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
                  <thead><tr>{a.breakdownHead.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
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
              <Groups groups={a.groups} where={t.whereLabel} />
            </div>
          </section>
        )}

        {showClient && (
          <section className={`${s.section} ${s.sectionAlt}`} id={view === 'ksiegowa' ? FEATURES_PATHS.anchor.clientModules : FEATURES_PATHS.anchor.functions} aria-labelledby="client-heading">
            <div className={s.wrap}>
              <div className={s.head}>
                <div>
                  <p className={s.label} style={{ marginBottom: 14 }}>{c.client.label}</p>
                  <h2 id="client-heading">{view === 'ksiegowa' ? p.clientsTitle : c.client.title}</h2>
                </div>
                <p>{view === 'ksiegowa' ? p.clientsLead : c.client.lead}</p>
              </div>
              <Groups groups={c.client.groups} where={t.whereLabel} />
            </div>
          </section>
        )}

        {showClient && c.upcoming && c.upcoming.items.length > 0 && (
          <section className={s.section} id="wkrotce" aria-labelledby="upcoming-heading">
            <div className={s.wrap}>
              <div className={s.head}>
                <div>
                  <p className={s.label} style={{ marginBottom: 14 }}>{c.upcoming.label}</p>
                  <h2 id="upcoming-heading">{c.upcoming.title}</h2>
                </div>
                <p>{c.upcoming.lead}</p>
              </div>
              <Groups groups={[{ id: 'wkrotce-lista', title: c.upcoming.label, items: c.upcoming.items }]} where={t.whereLabel} />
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
                <FeaturesCopyButton audience="ksiegowa" label={t.copyAccountant} copied={t.copied} error={t.copyError} className={s.btn} />
              )}
              {copyAudience !== 'ksiegowa' && (
                <FeaturesCopyButton audience="klient" label={t.copyClient} copied={t.copied} error={t.copyError} className={copyAudience === 'klient' ? s.btn : `${s.btn} ${s.btnLine}`} />
              )}
              <a href={featuresTextPath(copyAudience ?? 'wszystko')} target="_blank" rel="noopener" className={`${s.btn} ${s.btnLine}`}>{t.open}</a>
            </div>
          </div>
        </section>

        <section className={`${s.section} ${s.band} ${s.contact}`} id="kontakt" aria-labelledby="contact-heading">
          <div className={`${s.wrap} ${s.contactGrid}`}>
            <div>
              <h2 id="contact-heading">{c.contact.slogan}</h2>
              <p>{c.contact.title} {c.contact.lead}</p>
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
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}
