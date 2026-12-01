import type { ComponentType, ReactNode } from 'react'
import { InfoTip } from '@/components/personal/info-tip'

/**
 * Wyróżniona górna część listy (tytuł, przyciski, miesiące, statystyki) — spokojniejsza,
 * jasna wersja ciemnego „hero” z Panelu klienta, żeby nagłówek nie zlewał się z listą.
 */
export function ListHero({ children }: { children: ReactNode }) {
  return (
    <section className="relative overflow-hidden rounded-3xl border border-[oklch(0.27_0.09_262/0.22)] bg-[linear-gradient(135deg,oklch(0.27_0.09_262/0.16)_0%,oklch(0.27_0.09_262/0.10)_55%,oklch(0.70_0.14_166/0.14)_100%)] p-4 shadow-soft sm:p-6 dark:border-white/10 dark:bg-[linear-gradient(135deg,oklch(0.27_0.09_262/0.55)_0%,oklch(0.21_0.07_262/0.35)_55%,oklch(0.24_0.07_215/0.35)_100%)]">
      <div className="pointer-events-none absolute -top-24 -left-20 h-64 w-64 rounded-full bg-[oklch(0.70_0.14_166/0.12)] blur-3xl" />
      <div className="pointer-events-none absolute -right-16 -bottom-28 h-72 w-72 rounded-full bg-[oklch(0.82_0.11_85/0.10)] blur-3xl" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(oklch(0.27_0.09_262/0.07)_1px,transparent_1px)] [background-size:18px_18px] [mask-image:linear-gradient(180deg,black,transparent_60%)] dark:bg-[radial-gradient(oklch(1_0_0/0.05)_1px,transparent_1px)]" />
      <div className="relative space-y-4">{children}</div>
    </section>
  )
}

/** Wspólny nagłówek list faktur (Sprzedaż, Zakupy): tytuł po lewej, przyciski po prawej. */
export function ListHeader({
  title,
  subtitle,
  actions,
  icon: Icon,
  eyebrow,
}: {
  title: string
  subtitle: string
  actions: ReactNode
  icon?: ComponentType<{ className?: string }>
  eyebrow?: string
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-[16rem] flex-1 items-center gap-3">
        {Icon && (
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[linear-gradient(135deg,oklch(0.27_0.09_262)_0%,oklch(0.24_0.07_215)_100%)] shadow-soft ring-1 ring-white/15">
            <Icon className="h-5 w-5 text-[oklch(0.85_0.12_166)]" />
          </span>
        )}
        <div className="min-w-0">
          {eyebrow && <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">{eyebrow}</p>}
          <h1 className="text-3xl font-bold tracking-tight">{title} <InfoTip icon="help" label="Co tu widać?">{subtitle}</InfoTip></h1>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 sm:justify-end">{actions}</div>
    </div>
  )
}

/** Kafelek statystyki nad listą faktur. */
export function StatCard({ label, value, hint, danger }: { label: string; value: string; hint?: string; danger?: boolean }) {
  return (
    <div className={`rounded-lg border p-3 ${danger ? 'border-destructive/40 bg-destructive/5' : 'bg-card'}`}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-xl font-semibold tabular-nums ${danger ? 'text-destructive' : ''}`}>{value}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{children}</div>
}
