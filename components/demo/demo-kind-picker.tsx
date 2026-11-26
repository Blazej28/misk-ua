'use client'

import { useState } from 'react'
import { ArrowRight, Car, Check, CheckCircle2, ChevronDown, Flower2, HardHat, Loader2 } from 'lucide-react'
import { writeActiveCompanyId } from '@/lib/active-company'
import { DEMO_INFO, DEMO_KINDS, type DemoKind } from '@/lib/demo/kinds'
import { cn } from '@/lib/utils'
import d from './demo.module.css'

const ICON: Record<DemoKind, typeof HardHat> = { budowlana: HardHat, auto: Car, kwiaciarnia: Flower2 }
const SHOT: Record<DemoKind, { src: string; alt: string }> = {
  budowlana: { src: '/demo/karta-budowlana.svg', alt: 'Podgląd dema firmy budowlanej: projekt z budżetem, faktury i magazyn' },
  auto: { src: '/demo/karta-auto.svg', alt: 'Podgląd dema myjni: oferta z autem klienta i protokół odbioru ze zdjęciami' },
  kwiaciarnia: { src: '/demo/karta-kwiaciarnia.svg', alt: 'Podgląd dema kwiaciarni: faktury cykliczne za abonament i sprzedaż z kasy' },
}
/** Ile punktów pokazać od razu; reszta pod „więcej”. */
const TOP = 3

/**
 * Karty wyboru dema. Wybrana karta jest podświetlona i ma przycisk „Wejdź do dema” (onEnter).
 */
export function DemoKindPicker({
  value,
  onChange,
  onEnter,
  disabled,
  busy,
}: {
  value: DemoKind | null
  onChange: (k: DemoKind) => void
  onEnter?: (k: DemoKind) => void
  disabled?: boolean
  busy?: boolean
}) {
  const [open, setOpen] = useState<Partial<Record<DemoKind, boolean>>>({})
  return (
    <div className={d.grid} role="radiogroup" aria-label="Wybierz demo">
      {DEMO_KINDS.map(k => {
        const info = DEMO_INFO[k]
        const Icon = ICON[k]
        const on = value === k
        const more = info.shows.slice(TOP)
        const isOpen = !!open[k]
        const select = () => !disabled && onChange(k)
        return (
          <div
            key={k}
            role="radio"
            aria-checked={on}
            tabIndex={0}
            onClick={select}
            onKeyDown={e => {
              if (e.target !== e.currentTarget) return
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                select()
              }
            }}
            className={cn(d.card, on && d.cardOn, value && !on && d.dim)}
          >
            <div className={d.shot}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={SHOT[k].src} alt={SHOT[k].alt} loading="lazy" />
              {on && (
                <span className={d.badge}>
                  <Check /> Wybrane
                </span>
              )}
            </div>
            <div className={d.body}>
              <div className={d.title}>
                <span className={d.icon}>
                  <Icon />
                </span>
                <h3>{info.title}</h3>
              </div>
              <p className={d.short}>{info.short}</p>
              <ul className={d.points}>
                {info.shows.slice(0, TOP).map(s => (
                  <li key={s}>
                    <CheckCircle2 />
                    {s}
                  </li>
                ))}
                {isOpen &&
                  more.map(s => (
                    <li key={s} className={d.extra}>
                      <CheckCircle2 />
                      {s}
                    </li>
                  ))}
              </ul>
              {more.length > 0 && (
                <button
                  type="button"
                  className={cn(d.more, isOpen && d.moreOpen)}
                  aria-expanded={isOpen}
                  onClick={e => {
                    e.stopPropagation()
                    setOpen(o => ({ ...o, [k]: !o[k] }))
                  }}
                >
                  {isOpen ? 'Mniej' : `Więcej (${more.length})`} <ChevronDown />
                </button>
              )}
              <div className={d.cta}>
                {on && onEnter ? (
                  <button
                    type="button"
                    className={d.enter}
                    disabled={disabled}
                    onClick={e => {
                      e.stopPropagation()
                      onEnter(k)
                    }}
                  >
                    {busy ? <Loader2 className="animate-spin" /> : null}
                    Wejdź do dema <ArrowRight />
                  </button>
                ) : (
                  <span className={d.pick} aria-hidden>
                    Wybierz to demo
                  </span>
                )}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** Po założeniu lub wyborze demo: zapamiętaj firmę i wejdź do panelu (pełne przeładowanie, świeże dane). */
export function enterDemoCompany(userId: string, companyId: string) {
  writeActiveCompanyId(userId, companyId)
  window.location.href = '/client'
}
