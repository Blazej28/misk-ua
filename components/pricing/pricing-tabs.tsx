'use client'

import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { BUSINESS_EXTRAS, BUSINESS_PLANS, OFFICE_PRICING } from '@/lib/pricing/business'
import { PERSONAL_PLANS, PLAN_INFO } from '@/lib/personal/plans'
import { PRICES_VISIBLE } from '@/lib/pricing/visibility'
import { IndividualPricing } from '@/components/pricing/individual-pricing'

type Tab = 'firmy' | 'biura' | 'prywatnie'
const TABS: { id: Tab; label: string }[] = [
  { id: 'firmy', label: 'Dla firm' },
  { id: 'biura', label: 'Dla biur rachunkowych' },
  { id: 'prywatnie', label: 'Prywatnie' },
]

function Card({ name, price, unit, sub, items, highlight, picked, onPick }: { name: string; price: string; unit?: string; sub?: string; items: string[]; highlight?: boolean; picked?: boolean; onPick?: () => void }) {
  const active = onPick ? picked : highlight
  return (
    <div
      role={onPick ? 'button' : undefined}
      tabIndex={onPick ? 0 : undefined}
      aria-pressed={onPick ? !!picked : undefined}
      onClick={onPick}
      onKeyDown={onPick ? e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick() } } : undefined}
      className={cn(
        'flex flex-col gap-2 rounded-2xl border bg-card p-4 text-left transition',
        onPick && 'cursor-pointer hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
        active && 'border-primary bg-primary/[0.04] shadow-md ring-2 ring-primary',
      )}
    >
      <p className="flex items-center justify-between gap-2 font-semibold">
        {name}
        {onPick && active && <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">wybrany</span>}
      </p>
      <p className="text-2xl font-bold leading-none">
        {price}
        {unit && <span className="ml-1 text-xs font-normal text-muted-foreground">{unit}</span>}
      </p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
      <ul className="space-y-1 text-sm text-muted-foreground">
        {items.map(i => (
          <li key={i} className="flex gap-1.5">
            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
            <span>{i}</span>
          </li>
        ))}
      </ul>
      {onPick && (
        <a
          href="/register"
          onClick={e => e.stopPropagation()}
          className={cn(
            'mt-auto inline-flex justify-center rounded-lg px-3 py-2 text-sm font-semibold transition',
            active ? 'bg-primary !text-primary-foreground hover:brightness-110' : 'border !text-foreground hover:border-primary',
          )}
        >
          Wybieram {name}
        </a>
      )}
    </div>
  )
}

/** Kotwice #cennik-firmy, #cennik-biura, #cennik-prywatnie otwierają od razu właściwą zakładkę. */
const HASH_TAB: Record<string, Tab> = { '#cennik-firmy': 'firmy', '#cennik-biura': 'biura', '#cennik-prywatnie': 'prywatnie' }

export function PricingTabs() {
  if (!PRICES_VISIBLE) return <IndividualPricing />
  return <PricingTabsVisible />
}

function PricingTabsVisible() {
  const [tab, setTab] = useState<Tab>('firmy')
  const [pickedBusiness, setPickedBusiness] = useState(() => BUSINESS_PLANS.find(p => p.highlight)?.name ?? BUSINESS_PLANS[0].name)
  const [pickedPersonal, setPickedPersonal] = useState<string>(PERSONAL_PLANS[1] ?? PERSONAL_PLANS[0])

  useEffect(() => {
    const fromHash = () => {
      const t = HASH_TAB[window.location.hash]
      if (!t) return
      setTab(t)
      document.getElementById('cennik')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
    fromHash()
    window.addEventListener('hashchange', fromHash)
    return () => window.removeEventListener('hashchange', fromHash)
  }, [])
  return (
    <div className="space-y-5">
      <div role="tablist" aria-label="Cennik" className="mx-auto flex w-fit max-w-full flex-wrap justify-center gap-1 rounded-xl border bg-muted/50 p-1">
        {TABS.map(t => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              'rounded-lg px-3 py-1.5 text-sm font-medium transition',
              tab === t.id ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-background hover:text-foreground',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'firmy' && (
        <div role="tabpanel" className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {BUSINESS_PLANS.map(p => (
              <Card key={p.name} name={p.name} price={p.price === 0 ? '0 zł' : `${p.price} zł`} unit="netto / mies." sub={p.forWhom} items={p.limits} picked={pickedBusiness === p.name} onPick={() => setPickedBusiness(p.name)} />
            ))}
          </div>
          <p className="text-center text-sm text-muted-foreground">
            <strong className="text-foreground">{BUSINESS_EXTRAS.cooperation.name} {BUSINESS_EXTRAS.cooperation.price} zł</strong>: {BUSINESS_EXTRAS.cooperation.text}.
            {' '}<strong className="text-foreground">Kadry i płace</strong>: +{BUSINESS_EXTRAS.hrPerEmployee} zł za pracownika.
          </p>
          <p className="text-center text-xs text-muted-foreground">
            {BUSINESS_EXTRAS.included} {BUSINESS_EXTRAS.overage} {BUSINESS_EXTRAS.yearly}
          </p>
        </div>
      )}

      {tab === 'biura' && (
        <div role="tabpanel" className="mx-auto grid max-w-4xl gap-3 md:grid-cols-2">
          <Card
            name="Biuro rachunkowe lub księgowa"
            price={`${OFFICE_PRICING.percent}%`}
            unit={`opłat klientów, min. ${OFFICE_PRICING.minPerClient} zł netto za klienta`}
            items={OFFICE_PRICING.points}
            highlight
          />
          <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4 text-sm text-muted-foreground">
            <p><strong className="text-foreground">Przykład:</strong> {OFFICE_PRICING.example}</p>
            <p>{OFFICE_PRICING.byDocuments}</p>
            <p>Klienci, którzy przychodzą sami z własną księgową, płacą pakiet Współpraca, dopóki ich księgowa nie przejdzie na ten model.</p>
          </div>
        </div>
      )}

      {tab === 'prywatnie' && (
        <div role="tabpanel" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {PERSONAL_PLANS.map(p => {
            const info = PLAN_INFO[p]
            return (
              <Card key={p} name={info.name} price={info.price === 0 ? 'Bezpłatnie' : `${info.price} zł`} unit={info.price === 0 ? undefined : 'brutto / rok'} items={info.features} picked={pickedPersonal === p} onPick={() => setPickedPersonal(p)} />
            )
          })}
        </div>
      )}

      <p className="text-center text-sm text-muted-foreground">
        Potrzebujesz wyceny indywidualnej?{' '}
        <a href="tel:+48731282923" className="font-medium text-primary hover:underline">Zadzwoń: 731 282 923</a>
        {' albo '}
        <a href="https://wa.me/48731282923" target="_blank" rel="noopener noreferrer" className="font-medium text-primary hover:underline">napisz na WhatsApp</a>
      </p>
    </div>
  )
}
