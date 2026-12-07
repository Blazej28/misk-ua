import Image from 'next/image'
import Link from 'next/link'
import s from '@/components/public-site/site.module.css'
import f from '@/components/public-site/features.module.css'
import { siteFonts } from '@/components/public-site/fonts'
import { FeaturesCopyButton } from '@/components/public-site/features-copy'
import type { FeatureGroup, FeaturesContent } from '@/lib/marketing/features-types'

/**
 * Publiczna strona „Funkcje” (/funkcje): oszczędność czasu dla księgowej i pełna lista funkcji dla firm.
 * Wspólna dla PL, SK i UA – teksty są w lib/marketing/features.ts.
 */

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
                <b>{i.name}</b> – {i.text}
                {i.where && <span className={f.where}>{where}: {i.where}</span>}
              </li>
            ))}
          </ul>
        </article>
      ))}
    </div>
  )
}

export function FeaturesPage({ c }: { c: FeaturesContent }) {
  const a = c.accountant
  const t = c.textVersion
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
            <a href="#dla-ksiegowej" className={s.navHide}>{c.nav.accountant}</a>
            <a href="#dla-firmy" className={s.navHide}>{c.nav.client}</a>
            {c.upcoming && <a href="#wkrotce" className={s.navHide}>{c.nav.upcoming}</a>}
            <a href="#tekst" className={s.navHide}>{c.nav.text}</a>
            <Link href="/login" className={s.navHide}>{c.nav.login}</Link>
            <Link href="/register" className={`${s.btn} ${s.btnSm}`}>{c.nav.register}</Link>
          </nav>
        </div>
      </header>

      <main>
        <section className={s.hero} aria-labelledby="hero-heading">
          <div className={s.wrap}>
            <p className={s.label}>{c.hero.label}</p>
            <h1 id="hero-heading">
              {c.hero.title} <em>{c.hero.titleEm}</em>
            </h1>
            <p className={s.lead}>{c.hero.lead}</p>
            <div className={s.actions}>
              <a href="#dla-ksiegowej" className={s.btn}>{c.hero.ctaAccountant}</a>
              <a href="#dla-firmy" className={`${s.btn} ${s.btnLine}`}>{c.hero.ctaClient}</a>
              <a href="#tekst" className={`${s.btn} ${s.btnLine}`}>{c.hero.ctaText}</a>
            </div>
            <p className={f.updated}>{c.updatedLabel}: {c.updated}</p>
          </div>
        </section>

        <section className={s.strip} aria-label={c.nav.accountant}>
          <div className={s.wrap}>
            <div className={f.highlights}>
              {c.highlights.map(h => (
                <div key={h.label} className={f.highlight}><strong>{h.value}</strong><span>{h.label}</span></div>
              ))}
            </div>
          </div>
        </section>

        <section className={s.section} id="dla-ksiegowej" aria-labelledby="acc-heading">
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

        <section className={`${s.section} ${s.sectionAlt}`} id="dla-firmy" aria-labelledby="client-heading">
          <div className={s.wrap}>
            <div className={s.head}>
              <div>
                <p className={s.label} style={{ marginBottom: 14 }}>{c.client.label}</p>
                <h2 id="client-heading">{c.client.title}</h2>
              </div>
              <p>{c.client.lead}</p>
            </div>
            <Groups groups={c.client.groups} where={t.whereLabel} />
          </div>
        </section>

        {c.upcoming && c.upcoming.items.length > 0 && (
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
              <FeaturesCopyButton audience="ksiegowa" label={t.copyAccountant} copied={t.copied} error={t.copyError} className={s.btn} />
              <FeaturesCopyButton audience="klient" label={t.copyClient} copied={t.copied} error={t.copyError} className={`${s.btn} ${s.btnLine}`} />
              <FeaturesCopyButton audience="wszystko" label={t.copyAll} copied={t.copied} error={t.copyError} className={`${s.btn} ${s.btnLine}`} />
              <a href="/funkcje/tekst" target="_blank" rel="noopener" className={`${s.btn} ${s.btnLine}`}>{t.open}</a>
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
