import Image from 'next/image'
import Link from 'next/link'
import s from '@/components/public-site/site.module.css'
import t from '@/components/public-site/tutorials.module.css'
import { siteFonts } from '@/components/public-site/fonts'
import { TutorialArt } from '@/components/public-site/tutorial-art'
import { TutorialPlayer } from '@/components/public-site/tutorial-player'
import { tutorialMinutes, type Tutorial, type TutorialBranch, type TutorialsContent } from '@/lib/marketing/tutorials-types'

/**
 * Publiczne strony samouczków: lista według branż (/samouczki) i pojedynczy samouczek (/samouczki/[slug]).
 * Wspólne dla PL, SK i UA – teksty i scenki są w lib/marketing/tutorials.ts.
 */

function Header({ c }: { c: TutorialsContent }) {
  return (
    <header className={s.header}>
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
          <Link href={c.paths.index} className={s.navHide}>{c.ui.all}</Link>
          <Link href={c.paths.features} className={s.navHide}>{c.ui.allFeatures}</Link>
          <Link href="/register" className={`${s.btn} ${s.btnSm}`}>{c.ui.register}</Link>
        </nav>
      </div>
    </header>
  )
}

function Tile({ tut, c }: { tut: Tutorial; c: TutorialsContent }) {
  return (
    <Link href={`${c.paths.index}/${tut.slug}`} className={t.tile}>
      <div className={t.tileArt}>
        <TutorialArt art={tut.scenes[0].art} />
        <span className={t.play} aria-hidden="true">▶</span>
      </div>
      <div className={t.tileBody}>
        <h3>{tut.title}</h3>
        <p>{tut.lead}</p>
        <div className={t.meta}>
          <span>{tut.scenes.length} {c.ui.scenes}</span>
          <span>· ok. {tutorialMinutes(tut).toLocaleString(c.lang === 'ua' ? 'uk' : c.lang)} {c.ui.minutes}</span>
          {tut.soon && <span className={t.soon}>{c.ui.soon}</span>}
        </div>
      </div>
    </Link>
  )
}

export function TutorialsIndex({ c }: { c: TutorialsContent }) {
  const branches = c.branches.filter(b => b.id !== 'wszystkie') as { id: TutorialBranch; label: string; lead?: string }[]
  return (
    <div className={`${s.page} ${siteFonts}`} lang={c.lang} data-no-i18n>
      <Header c={c} />
      <main className={s.wrap}>
        <section className={t.hero}>
          <span className={t.label}>{c.hero.label}</span>
          <h1>{c.hero.title}</h1>
          <p>{c.hero.lead}</p>
          <nav className={t.filters} aria-label={c.ui.all}>
            {branches.map(b => <a key={b.id} href={`#${b.id}`}>{b.label}</a>)}
          </nav>
        </section>
        {branches.map(b => {
          const list = c.tutorials.filter(x => x.branches.includes(b.id))
          if (!list.length) return null
          return (
            <section key={b.id} id={b.id} className={t.branch}>
              <h2>{b.label}</h2>
              {b.lead && <p>{b.lead}</p>}
              <div className={t.grid}>{list.map(x => <Tile key={x.slug} tut={x} c={c} />)}</div>
            </section>
          )
        })}
        <p className={t.small}>{c.ui.note}</p>
        <div className={t.after} style={{ paddingBottom: 48 }}>
          <Link href={c.paths.features} className={s.btn}>{c.ui.allFeatures}</Link>
          <Link href="/demo" className={`${s.btn} ${s.btnLine}`}>{c.ui.demo}</Link>
        </div>
      </main>
    </div>
  )
}

export function TutorialDetail({ c, tut }: { c: TutorialsContent; tut: Tutorial }) {
  const related = c.tutorials.filter(x => x.slug !== tut.slug && x.branches.some(b => tut.branches.includes(b))).slice(0, 3)
  const branchLabels = tut.branches.map(b => c.branches.find(x => x.id === b)?.label).filter(Boolean).join(' · ')
  return (
    <div className={`${s.page} ${siteFonts}`} lang={c.lang} data-no-i18n>
      <Header c={c} />
      <main className={s.wrap}>
        <section className={t.hero} style={{ paddingBottom: 0 }}>
          <span className={t.label}>{branchLabels}{tut.soon ? ` · ${c.ui.soon}` : ''}</span>
          <h1>{tut.title}</h1>
          <p>{tut.lead}</p>
          <TutorialPlayer tut={tut} c={c} />
          <p className={t.small}>{c.ui.feature}: {tut.feature}. {c.ui.note} {c.ui.noVoice}</p>
          <div className={t.after}>
            <Link href={c.paths.index} className={`${s.btn} ${s.btnLine}`}>← {c.ui.all}</Link>
            <Link href={c.paths.features} className={`${s.btn} ${s.btnLine}`}>{c.ui.allFeatures}</Link>
            <Link href="/register" className={s.btn}>{c.ui.register}</Link>
          </div>
        </section>
        {related.length > 0 && (
          <section className={t.related}>
            <h2>{c.ui.watch}</h2>
            <div className={t.grid}>{related.map(x => <Tile key={x.slug} tut={x} c={c} />)}</div>
          </section>
        )}
      </main>
    </div>
  )
}
