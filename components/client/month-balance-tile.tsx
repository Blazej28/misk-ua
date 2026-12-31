'use client'

import { TrendingDown, TrendingUp, Minus } from 'lucide-react'

/**
 * Kafel „Bilans miesiąca” w nagłówku Panelu klienta: sprzedaż netto minus koszty netto
 * (te same liczby co kafelki „Sprzedaż” i „Zakupy” pod spodem), na plus zielono, na minus czerwono.
 * Niżej: szacunek podatku dochodowego i składek, gdy są, oraz „Szacowany wynik po podatkach”. To wynik z faktur,
 * nie stan konta: pieniądze pokazuje osobny kafel „Pieniądze na rachunkach”, a należności „Należności od klientów”.
 * Stała wysokość i ten sam układ w czasie ładowania, żeby nagłówek nie skakał.
 */
export function MonthBalanceTile({
  sales,
  costs,
  incomeTax,
  social,
  loading,
  empty,
  fmt,
}: {
  /** Sprzedaż netto miesiąca; null = brak danych (wczytywanie albo błąd) (wg daty sprzedaży, bez wersji roboczych, z kasą fiskalną) */
  sales: number | null
  /** Zakupy netto miesiąca (jak kafelek „Zakupy”) */
  costs: number | null
  /** Podatek dochodowy za miesiąc (kwota od księgowej albo szacunek; SK daň z príjmov, UA ЄП), etykieta gotowa do pokazania */
  incomeTax: { label: string; amount: number; estimate: boolean } | null
  /** Składki od księgowej za miesiąc (ZUS / Odvody / ЄСВ), gdy przesłane */
  social: { label: string; amount: number } | null
  loading: boolean
  /** Napis zamiast kwoty, gdy danych jeszcze nie ma („…”) albo nie udało się ich wczytać („—”) */
  empty: string
  fmt: (v: number) => string
}) {
  const round = (v: number) => Math.round(v * 100) / 100
  const known = sales !== null && costs !== null
  const result = known ? round(sales - costs) : 0
  const taxes = round((incomeTax?.amount ?? 0) + (social?.amount ?? 0))
  const afterTax = round(result - taxes)
  const showAfter = known && (!!incomeTax || !!social)
  const tone = (v: number) =>
    v > 0.005 ? 'text-[oklch(0.82_0.16_155)]' : v < -0.005 ? 'text-[oklch(0.74_0.19_25)]' : 'text-white'
  const signed = (v: number) => (v > 0.005 ? `+${fmt(v)}` : v < -0.005 ? `−${fmt(Math.abs(v))}` : fmt(0))
  // Odejmowana kwota: bez „−” przy zerze
  const minus = (v: number) => (Math.abs(v) > 0.005 ? `−${fmt(Math.abs(v))}` : fmt(0))
  // Duża kwota zawsze w całości: im dłuższa, tym mniejsza czcionka (bez ucinania wielokropkiem)
  const big = known ? signed(result) : empty
  const bigSize =
    big.length > 17
      ? 'text-xl @sm:text-2xl'
      : big.length > 13
        ? 'text-xl @xs:text-2xl @xl:text-[1.65rem]'
        : 'text-2xl @xs:text-3xl'
  const Icon = result > 0.005 ? TrendingUp : result < -0.005 ? TrendingDown : Minus
  const ring =
    result > 0.005
      ? 'ring-[oklch(0.70_0.14_155/0.45)]'
      : result < -0.005
        ? 'ring-[oklch(0.65_0.19_25/0.5)]'
        : 'ring-white/10'
  const glow =
    result > 0.005
      ? 'bg-[oklch(0.70_0.14_155/0.10)]'
      : result < -0.005
        ? 'bg-[oklch(0.65_0.19_25/0.12)]'
        : 'bg-white/[0.06]'

  // Układ wg szerokości samego kafla (container query), nie okna: obok siebie dopiero, gdy kwota i rozpisanie
  // mieszczą się bez nachodzenia (np. przy otwartym kalendarzu z boku kafel jest wąski i układa się w kolumnę)
  return (
    <div className="@container h-full min-w-0">
      <div
        className={`flex h-full min-h-[148px] min-w-0 flex-col justify-between gap-3 rounded-xl px-4 py-3 ring-1 transition-colors @xl:flex-row @xl:items-center @xl:gap-5 ${glow} ${ring}`}
        title="Sprzedaż netto minus koszty netto za wybrany miesiąc (bez wersji roboczych). VAT nie jest wliczony – jest osobno w kafelku VAT."
      >
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/50">Bilans miesiąca</p>
          <p
            className={`mt-1 flex items-center gap-2 whitespace-nowrap font-bold tracking-tight tabular-nums transition-opacity ${bigSize} ${tone(result)} ${loading ? 'opacity-50' : ''}`}
          >
            <Icon className="h-5 w-5 shrink-0" />
            <span className="min-w-0">{big}</span>
          </p>
          <p className="mt-0.5 text-xs text-white/60">
            {!known
              ? 'bez danych o wyniku'
              : result > 0.005
                ? 'na plus: zysk przed podatkami'
                : result < -0.005
                  ? 'na minus: koszty większe niż sprzedaż'
                  : 'bez zysku i bez straty'}
          </p>
        </div>

        <div className="w-full shrink-0 space-y-0.5 text-[12px] tabular-nums text-white/60 @xl:w-[260px] @3xl:w-[270px]">
          <p className="flex justify-between gap-3">
            <span>Sprzedaż netto</span>
            <span className="whitespace-nowrap text-white/85">{sales === null ? empty : fmt(sales)}</span>
          </p>
          <p className="flex justify-between gap-3">
            <span>Koszty netto</span>
            <span className="whitespace-nowrap text-white/85">{costs === null ? empty : minus(costs)}</span>
          </p>
          {incomeTax && (
            <p className="flex justify-between gap-3">
              <span>
                {incomeTax.label}
                {incomeTax.estimate && <span> (szacunek)</span>}
              </span>
              <span className="whitespace-nowrap text-white/85">{minus(incomeTax.amount)}</span>
            </p>
          )}
          {social && (
            <p className="flex justify-between gap-3">
              <span>{social.label}</span>
              <span className="whitespace-nowrap text-white/85">{minus(social.amount)}</span>
            </p>
          )}
          {showAfter ? (
            <p className="mt-1 flex justify-between gap-3 border-t border-white/10 pt-1 text-[13px] font-semibold">
              <span className="text-white/80">Szacowany wynik po podatkach</span>
              <span className={`whitespace-nowrap ${tone(afterTax)}`}>{signed(afterTax)}</span>
            </p>
          ) : (
            <p className="mt-1 border-t border-white/10 pt-1 text-[11px] text-white/55">Kwoty netto, VAT osobno</p>
          )}
          <p className="text-[11px] text-white/55">Wynik z faktur, nie stan konta</p>
        </div>
      </div>
    </div>
  )
}
