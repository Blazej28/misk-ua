import Link from 'next/link'
import type { FeaturesContent, NewsItem } from '@/lib/marketing/features-types'
import n from './home-news.module.css'

/**
 * Sekcja „Nowości” + „Planujemy” na publicznej stronie głównej (/welcome, adres „/” dla gościa).
 * Treść bierze się sama z lib/marketing/features.ts (NEWS, ROADMAP, „Stan na”) – strona główna
 * pokazuje zawsze to samo, co /funkcje, bez osobnego wpisywania. Teksty nagłówków podaje strona (język wersji).
 */
export interface HomeNewsLinks {
  href: string
  label: string
}

export function HomeNews({
  content,
  count = 6,
  links,
  id = 'nowosci',
}: {
  content: FeaturesContent
  /** Ile najnowszych wpisów pokazać. */
  count?: number
  /** Linki pod listą (np. pełna lista nowości, opis dla biur, opis dla firm). */
  links: HomeNewsLinks[]
  id?: string
}) {
  const news = content.news
  if (!news || news.items.length === 0) return null
  const latest: NewsItem[] = [...news.items]
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, count)
  const roadmap = content.roadmap
  const tags = content.tags
  const day = (iso: string) =>
    new Intl.DateTimeFormat(
      content.lang === 'uk' || content.lang === 'ua' ? 'uk-UA' : content.lang === 'sk' ? 'sk-SK' : 'uk-UA',
      {
        day: 'numeric',
        month: 'long',
        timeZone: 'UTC',
      },
    ).format(new Date(iso))

  return (
    <section className={n.section} id={id} aria-labelledby={`${id}-heading`}>
      <div className={n.wrap}>
        <div className={n.head}>
          <div>
            <p className={n.label}>{news.label}</p>
            <h2 id={`${id}-heading`}>{news.title}</h2>
          </div>
          <p className={n.lead}>
            <span className={n.updated}>
              {content.updatedLabel} {content.updated}
            </span>{' '}
            {news.lead}
          </p>
        </div>
        <div className={n.grid}>
          {latest.map(item => (
            <article key={`${item.date}-${item.name}`} className={n.card}>
              <p className={n.meta}>
                <span>{day(item.date)}</span>
                {tags && <span className={n.tag}>{tags[item.for]}</span>}
              </p>
              <h3>{item.name}</h3>
              <p className={n.text}>{item.text.charAt(0).toUpperCase() + item.text.slice(1)}</p>
            </article>
          ))}
        </div>
        <p className={n.links}>
          {links.map(l => (
            <Link key={l.href} href={l.href}>
              {l.label} →
            </Link>
          ))}
        </p>

        {roadmap && roadmap.items.length > 0 && (
          <div className={n.plan}>
            <div>
              <p className={n.label}>{roadmap.label}</p>
              <h3 className={n.planTitle}>{roadmap.title}</h3>
              <p className={n.lead}>{roadmap.lead}</p>
            </div>
            <ul className={n.planList}>
              {roadmap.items.map(p => (
                <li key={p.name}>
                  <b>{p.name}</b>
                  <span>
                    {p.text}
                    {p.when ? ` (${p.when})` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  )
}
