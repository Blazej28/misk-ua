'use client'

import { useLanguage } from '@/components/language-provider'

import { useState } from 'react'
import {
  Calculator,
  Car,
  Check,
  CheckCircle2,
  ChevronDown,
  Factory,
  Flower2,
  HardHat,
  Palmtree,
  Scissors,
  Truck,
  AirVent,
  Building2,
  Cake,
} from 'lucide-react'
import { writeActiveCompanyId } from '@/lib/active-company'
import { DEMO_INFO, DEMO_KINDS, type DemoKind, demoKindText } from '@/lib/demo/kinds'
import { cn } from '@/lib/utils'
import d from './demo.module.css'

const ICON: Record<DemoKind, typeof HardHat> = {
  budowlana: HardHat,
  auto: Car,
  kwiaciarnia: Flower2,
  salon: Scissors,
  transport: Truck,
  turystyka: Palmtree,
  biuro: Calculator,
  fop2: Cake,
  fop3: AirVent,
  tov: Building2,
}
const SHOT: Record<DemoKind, { src: string; alt: string }> = {
  budowlana: {
    src: '/demo/karta-budowlana.svg',
    alt: 'Podgląd dema firmy budowlanej: projekt z budżetem, faktury i magazyn',
  },
  auto: {
    src: '/demo/karta-auto.svg',
    alt: 'Podgląd dema myjni: oferta z autem klienta i protokół odbioru ze zdjęciami',
  },
  kwiaciarnia: {
    src: '/demo/karta-kwiaciarnia.svg',
    alt: 'Podgląd dema kwiaciarni: faktury cykliczne za abonament i sprzedaż z kasy',
  },
  salon: {
    src: '/demo/karta-salon.svg',
    alt: 'Podgląd dema salonu beauty: karnety i bony oraz utarg z kasy fiskalnej',
  },
  transport: {
    src: '/demo/karta-transport.svg',
    alt: 'Podgląd dema firmy transportowej: terminy polis i przeglądów floty oraz zlecenie przewozu',
  },
  turystyka: {
    src: '/demo/karta-turystyka.svg',
    alt: 'Podgląd dema biura podróży: kategorie kosztów z PKD 79.11.A i prowizje od organizatorów',
  },
  biuro: {
    src: '/demo/karta-ua-biuro.svg',
    alt: 'Демо бухгалтерського бюро: Панель бюро зі списком клієнтів і справами',
  },
  fop2: { src: '/demo/karta-ua-fop2.svg', alt: 'Демо ФОП 2 групи: календар податків і ліміт доходу' },
  fop3: { src: '/demo/karta-ua-fop3.svg', alt: 'Демо ФОП 3 групи з ПДВ: податки до сплати і склад' },
  tov: { src: '/demo/karta-ua-tov.svg', alt: 'Демо ТОВ на загальній системі: об’єкти, зарплата і податки' },
}
/** Ile punktów pokazać na wybranej karcie; reszta pod „więcej”. */
const TOP = 3

/**
 * Karty wyboru dema w wierszach (obrazek po lewej). Wybrana karta jest podświetlona.
 */
export function DemoKindPicker({
  value,
  onChange,
  disabled,
}: {
  value: DemoKind | null
  onChange: (k: DemoKind) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState<Partial<Record<DemoKind, boolean>>>({})
  const { lang } = useLanguage()
  const L =
    lang === 'ru'
      ? { aria: 'Выберите демо', on: 'Выбрано', less: 'Меньше', more: 'Больше', what: 'Что есть в демо' }
      : lang === 'en'
        ? { aria: 'Choose a demo', on: 'Selected', less: 'Less', more: 'More', what: 'What’s in the demo' }
        : { aria: 'Оберіть демо', on: 'Обрано', less: 'Менше', more: 'Більше', what: 'Що є в демо' }
  return (
    <div className={d.list} role="radiogroup" aria-label={L.aria} data-no-i18n>
      {DEMO_KINDS.map(k => {
        const info = demoKindText(k, lang)
        const Icon = ICON[k]
        const on = value === k
        const isOpen = !!open[k]
        // Zwinięta karta: tylko opis; wybrana: 3 najmocniejsze punkty; rozwinięta: wszystko
        const visible = isOpen ? info.shows : on ? info.shows.slice(0, TOP) : []
        const hidden = info.shows.length - visible.length
        const select = () => !disabled && onChange(k)
        return (
          <div
            key={k}
            // Karta klikalna myszą; wybór z klawiatury i czytnika ekranu – przycisk w tytule
            // (karta z role=radio nie może zawierać przycisku „Co jest w demo”: axe nested-interactive).
            onClick={select}
            className={cn(d.card, on && d.cardOn, value && !on && d.dim)}
          >
            <div className={d.shot}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={SHOT[k].src} alt={SHOT[k].alt} />
            </div>
            <div className={d.body}>
              <div className={d.title}>
                <span className={d.icon}>
                  <Icon />
                </span>
                <h3>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={on}
                    className={d.pick}
                    onClick={e => {
                      e.stopPropagation()
                      select()
                    }}
                  >
                    {info.title}
                  </button>
                </h3>
                {on && (
                  <span className={d.badge}>
                    <Check /> {L.on}
                  </span>
                )}
              </div>
              <p className={d.short}>{info.short}</p>
              <ul className={d.points}>
                {visible.map((s, i) => (
                  <li key={s} className={i >= TOP ? d.extra : undefined}>
                    <CheckCircle2 />
                    {s}
                  </li>
                ))}
                {(isOpen || hidden > 0) && (
                  <li>
                    <button
                      type="button"
                      className={cn(d.more, isOpen && d.moreOpen)}
                      aria-expanded={isOpen}
                      onClick={e => {
                        e.stopPropagation()
                        setOpen(o => ({ ...o, [k]: !o[k] }))
                      }}
                    >
                      {isOpen ? L.less : on ? `${L.more} (${hidden})` : `${L.what} (${hidden})`} <ChevronDown />
                    </button>
                  </li>
                )}
              </ul>
            </div>
          </div>
        )
      })}
    </div>
  )
}

/**
 * Po założeniu lub wyborze demo: zapamiętaj firmę i wejdź do panelu (pełne przeładowanie, świeże dane).
 * Demo biura rachunkowego otwiera Panel księgowej (lista klientów).
 */
export function enterDemoCompany(userId: string, companyId: string, accountant = false) {
  writeActiveCompanyId(userId, companyId)
  window.location.href = accountant ? '/' : '/client'
}
