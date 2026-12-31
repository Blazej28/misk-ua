'use client'

import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Moon, Sun } from 'lucide-react'
import s from '@/components/public-site/site.module.css'
import { LanguageSwitcher } from '@/components/language-switcher'
import { useTheme } from '@/lib/theme-provider'
import { useAuth } from '@/lib/auth'
import { useLanguage } from '@/components/language-provider'

/**
 * Jedno menu wszystkich stron publicznych (Можливості, Ціни, Інструкції, Демо):
 * te same pozycje w tej samej kolejności na każdej stronie, plus wybór języka i jasny/ciemny wygląd.
 * Teksty na sztywno po ukraińsku, rosyjsku i angielsku (data-no-i18n). Strona główna ma własny nagłówek (landing-ua).
 */
type Lang = 'uk' | 'ru' | 'en'
const T = {
  uk: {
    small: 'Моя Інтерактивна',
    big: 'Супер Бухгалтерка',
    home: 'MiSKa, головна сторінка',
    features: 'Можливості',
    pricing: 'Ціни',
    office: 'Бухгалтерам',
    firm: 'Фірмам',
    news: 'Новини',
    guides: 'Інструкції',
    demo: 'Демо',
    app: 'Моя програма',
    login: 'Увійти',
    register: 'Зареєструвати фірму',
    light: 'Увімкнути світлий вигляд сторінки',
    dark: 'Увімкнути темний вигляд сторінки',
  },
  ru: {
    small: 'Моя Інтерактивна',
    big: 'Супер Бухгалтерка',
    home: 'MiSKa, главная страница',
    features: 'Возможности',
    pricing: 'Цены',
    office: 'Бухгалтерам',
    firm: 'Компаниям',
    news: 'Новости',
    guides: 'Инструкции',
    demo: 'Демо',
    app: 'Моя программа',
    login: 'Войти',
    register: 'Зарегистрировать фирму',
    light: 'Включить светлый вид страницы',
    dark: 'Включить тёмный вид страницы',
  },
  en: {
    small: 'Моя Інтерактивна',
    big: 'Супер Бухгалтерка',
    home: 'MiSKa, home page',
    features: 'Features',
    pricing: 'Pricing',
    office: 'Accountants',
    firm: 'Companies',
    news: 'News',
    guides: 'Guides',
    demo: 'Demo',
    app: 'My app',
    login: 'Log in',
    register: 'Register a company',
    light: 'Switch the page to light mode',
    dark: 'Switch the page to dark mode',
  },
} as const

function useSiteTexts() {
  const { lang } = useLanguage()
  return T[(lang === 'ru' || lang === 'en' ? lang : 'uk') satisfies Lang]
}

const ITEMS: { href: string; label: keyof (typeof T)['uk']; match?: string[]; hide?: 'mid' | 'wide' }[] = [
  { href: '/funktsii', label: 'features', match: ['/funktsii', '/funktsii/tekst'] },
  { href: '/funktsii/dlia-bukhhalteriv', label: 'office', match: ['/funktsii/dlia-bukhhalteriv'], hide: 'mid' },
  { href: '/funktsii/dlia-firm', label: 'firm', match: ['/funktsii/dlia-firm'], hide: 'mid' },
  { href: '/welcome#novyny', label: 'news', hide: 'wide' },
  { href: '/instruktsii', label: 'guides', match: ['/instruktsii'], hide: 'wide' },
  { href: '/demo', label: 'demo', match: ['/demo'] },
]

function isCurrent(pathname: string | null, match?: string[]) {
  if (!pathname || !match) return false
  return match.some(m => (m === '/instruktsii' ? pathname === m || pathname.startsWith(`${m}/`) : pathname === m))
}

/** Przełącznik jasny/ciemny wygląd strony (zapamiętany w przeglądarce, osobno od motywu programu). */
export function SiteThemeToggle() {
  const { siteTheme, setSiteTheme } = useTheme()
  const t = useSiteTexts()
  const dark = siteTheme === 'dark'
  const label = dark ? t.light : t.dark
  return (
    <button
      type="button"
      className={s.navIcon}
      onClick={() => setSiteTheme(dark ? 'light' : 'dark')}
      aria-label={label}
      title={label}
    >
      {dark ? <Sun aria-hidden /> : <Moon aria-hidden />}
    </button>
  )
}

export function SiteHeader({ className }: { className?: string }) {
  const pathname = usePathname()
  const t = useSiteTexts()
  const { currentUser, isLoading } = useAuth()
  const loggedIn = !isLoading && !!currentUser && !currentUser.is_demo && !currentUser.preview_by

  return (
    <header className={`${s.header} ${className ?? ''}`} data-no-i18n>
      <div className={s.wrap}>
        <Link href="/welcome" className={s.brand} aria-label={t.home}>
          <span className={s.brandImg}>
            <Image src="/images/logo.webp" alt="" fill sizes="40px" style={{ objectFit: 'cover' }} />
          </span>
          <span className={s.brandText}>
            <small>{t.small}</small>
            <b>{t.big}</b>
          </span>
        </Link>
        <nav className={`${s.nav} ${s.navTight}`} aria-label="Menu">
          {ITEMS.map(item => (
            <Link
              key={item.href}
              href={item.href}
              className={`${s.navHide} ${item.hide === 'mid' ? s.navMid : item.hide === 'wide' ? s.navWide : ''}`}
              aria-current={isCurrent(pathname, item.match) ? 'page' : undefined}
            >
              {t[item.label]}
            </Link>
          ))}
          {loggedIn ? (
            <Link href="/" className={`${s.btn} ${s.btnSm}`}>
              {t.app}
            </Link>
          ) : (
            <>
              {/* Widoczne też na telefonie: znajoma użytkowniczki szukała logowania na stronie głównej */}
              <Link href="/login" className={s.navLogin}>
                {t.login}
              </Link>
              <Link href="/register" className={`${s.btn} ${s.btnSm}`}>
                {t.register}
              </Link>
            </>
          )}
          <span className={s.navTools}>
            {/* Wybór języka programu (ten sam co na logowaniu i w menu konta) */}
            <LanguageSwitcher className={s.navLang} />
            <SiteThemeToggle />
          </span>
        </nav>
      </div>
    </header>
  )
}
