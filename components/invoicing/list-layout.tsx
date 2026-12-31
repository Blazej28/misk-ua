'use client'

import { createContext, useContext, type ComponentType, type ReactNode } from 'react'
import { InfoTip } from '@/components/personal/info-tip'
import { TabsList, TabsTrigger } from '@/components/ui/tabs'

/**
 * Zakładki „segregatora” nad kolorowym nagłówkiem listy (strona Faktury). Gdy strona je poda,
 * ListHero rysuje je na swojej górnej krawędzi (aktywna zakładka to ta sama kartka), a `afterHero`
 * (np. kafelki „Do akceptacji”, „Ze zdjęć”) pod nagłówkiem.
 */
export const FolderTabsContext = createContext<{ tabs: ReactNode; afterHero?: ReactNode } | null>(null)

/**
 * Kolor kartki segregatora (nieprzezroczysty, żeby zakładka i nagłówek były jednym kształtem):
 * --fold = tło kartki, --fold-b = jej ramka. Ustawiane na kartce i na aktywnej zakładce.
 */
export const FOLDER_VARS =
  '[--fold:color-mix(in_oklch,oklch(0.27_0.09_262)_14%,var(--background))] [--fold-b:color-mix(in_oklch,oklch(0.27_0.09_262)_24%,var(--background))] dark:[--fold:color-mix(in_oklch,oklch(0.27_0.09_262)_60%,var(--background))] dark:[--fold-b:color-mix(in_oklch,oklch(1_0_0)_12%,var(--fold))]'

/** Zakładki segregatora (strona Faktury) – podawane do ListHero przez FolderTabsContext. */
export function FolderTabsRow({
  tabs,
  extra,
}: {
  tabs: { value: string; label: string; short: string; icon: ComponentType<{ className?: string }> }[]
  /** Przycisk po prawej stronie rzędu zakładek (np. „Widoki”). */
  extra?: ReactNode
}) {
  const row = (
    // Zakładki segregatora na górnej krawędzi kolorowej kartki: aktywna ma kolor kartki i łączy się z nią
    // wklęsłymi zaokrągleniami (::before / ::after, 12 px, wygładzone krawędzie). Wszystkie zakładki mają
    // tę samą wysokość i górną krawędź (nieaktywne kończą się 1 px nad ramką kartki), bez zmiany przy najechaniu. Wcięcie px-7/sm:px-8 jest większe niż zaokrąglenie rogu kartki
    // (rounded-tl-2xl), żeby wklęsły łuk pierwszej zakładki nie wchodził na zaokrąglony róg.
    <TabsList className="relative z-10 -mb-px flex h-auto w-full items-end justify-start gap-1.5 overflow-x-auto overflow-y-hidden rounded-none border-0 bg-transparent px-7 pt-1 pb-0 shadow-none [scrollbar-width:none] sm:px-8">
      {tabs.map(t => (
        <TabsTrigger
          key={t.value}
          value={t.value}
          className={`group relative h-auto flex-none gap-1.5 rounded-b-none rounded-t-2xl border border-b-0 px-3 text-[13px] font-medium shadow-none transition-colors duration-200 sm:px-4 sm:text-sm ${FOLDER_VARS}
            data-[state=inactive]:mb-px data-[state=inactive]:border-border/60 data-[state=inactive]:bg-muted/80 data-[state=inactive]:pt-2 data-[state=inactive]:pb-[7px] data-[state=inactive]:text-muted-foreground data-[state=inactive]:hover:bg-muted data-[state=inactive]:hover:text-foreground
            data-[state=active]:border-[color:var(--fold-b)] data-[state=active]:bg-[color:var(--fold)] data-[state=active]:z-10 data-[state=active]:py-2 data-[state=active]:text-foreground data-[state=active]:shadow-none dark:data-[state=active]:border-[color:var(--fold-b)] dark:data-[state=active]:bg-[color:var(--fold)]
            before:pointer-events-none before:absolute before:bottom-0 before:-left-3 before:hidden before:h-3 before:w-3 before:bg-[image:radial-gradient(circle_at_0_0,transparent_10.6px,var(--fold-b)_11.1px,var(--fold-b)_11.7px,var(--fold)_12.2px)] data-[state=active]:before:block
            after:pointer-events-none after:absolute after:-right-3 after:bottom-0 after:hidden after:h-3 after:w-3 after:bg-[image:radial-gradient(circle_at_100%_0,transparent_10.6px,var(--fold-b)_11.1px,var(--fold-b)_11.7px,var(--fold)_12.2px)] data-[state=active]:after:block`}
        >
          <t.icon className="h-4 w-4 opacity-70 group-data-[state=active]:text-[oklch(0.55_0.12_166)] group-data-[state=active]:opacity-100" />
          <span className="sm:hidden">{t.short}</span>
          <span className="hidden sm:inline">{t.label}</span>
        </TabsTrigger>
      ))}
    </TabsList>
  )
  if (!extra) return row
  return (
    <div className="flex items-end gap-2">
      <div className="min-w-0 flex-1">{row}</div>
      <div className="shrink-0 pb-1.5">{extra}</div>
    </div>
  )
}

/**
 * Wyróżniona górna część listy (tytuł, przyciski, miesiące, statystyki) — spokojniejsza,
 * jasna wersja ciemnego „hero” z Panelu klienta, żeby nagłówek nie zlewał się z listą.
 */
export function ListHero({ children }: { children: ReactNode }) {
  const folder = useContext(FolderTabsContext)
  const section = (
    <section
      className={`relative overflow-hidden rounded-3xl border p-4 shadow-soft sm:p-6 ${
        folder
          ? `${FOLDER_VARS} rounded-tl-2xl border-[color:var(--fold-b)] bg-[color:var(--fold)] bg-[image:linear-gradient(135deg,transparent_0%,transparent_45%,oklch(0.70_0.14_166/0.14)_100%)]`
          : 'border-[oklch(0.27_0.09_262/0.22)] dark:border-white/10 bg-[linear-gradient(135deg,oklch(0.27_0.09_262/0.16)_0%,oklch(0.27_0.09_262/0.10)_55%,oklch(0.70_0.14_166/0.14)_100%)] dark:bg-[linear-gradient(135deg,oklch(0.27_0.09_262/0.55)_0%,oklch(0.21_0.07_262/0.35)_55%,oklch(0.24_0.07_215/0.35)_100%)]'
      }`}
    >
      {/* W segregatorze górny pas kartki ma czysty kolor zakładki (bez poświaty i kropek), żeby zakładka przechodziła w kartkę bez szwu. */}
      {!folder && (
        <div className="pointer-events-none absolute -top-24 -left-20 h-64 w-64 rounded-full bg-[oklch(0.70_0.14_166/0.12)] blur-3xl" />
      )}
      <div className="pointer-events-none absolute -right-16 -bottom-28 h-72 w-72 rounded-full bg-[oklch(0.82_0.11_85/0.10)] blur-3xl" />
      <div
        className={`pointer-events-none absolute inset-0 bg-[radial-gradient(oklch(0.27_0.09_262/0.07)_1px,transparent_1px)] [background-size:18px_18px] ${folder ? '[mask-image:linear-gradient(180deg,transparent_0,black_3rem,transparent_60%)]' : '[mask-image:linear-gradient(180deg,black,transparent_60%)]'} dark:bg-[radial-gradient(oklch(1_0_0/0.05)_1px,transparent_1px)]`}
      />
      <div className="relative space-y-4">{children}</div>
    </section>
  )
  if (!folder) return section
  return (
    <>
      {/* Bez animacji przesuwu: przy przełączaniu zakładek nagłówek stoi w miejscu. */}
      <div>
        {folder.tabs}
        {section}
      </div>
      {folder.afterHero}
    </>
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
          {eyebrow && (
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">{eyebrow}</p>
          )}
          <h1 className="text-3xl font-bold tracking-tight">
            {title}{' '}
            <InfoTip icon="help" label="Co tu widać?">
              {subtitle}
            </InfoTip>
          </h1>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 sm:justify-end">{actions}</div>
    </div>
  )
}

/** Kafelek statystyki nad listą faktur. */
export function StatCard({
  label,
  value,
  hint,
  danger,
}: {
  label: string
  value: string
  hint?: string
  danger?: boolean
}) {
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
