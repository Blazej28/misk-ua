'use client'

import { APP_LOCALE } from '@/lib/country'
import { KPIR_COLUMNS, MONTH_NAMES, ROMAN, type ColSums, type KpirSumsReport } from '@/lib/kpir/sums-report'

/**
 * Wydruk „Zestawienie sum KPiR” (A4, pionowo) – w układzie znanym z programów księgowych:
 * sumy miesiąca z ramką Przychód / Wydatki / Dochód, sumy bieżąco i narastająco, dochód bieżąco i narastająco,
 * dochód roczny i (dla JDG) składki ZUS właściciela. Widoczny tylko przy drukowaniu.
 */

const n = (v: number) =>
  v ? v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ /g, ' ') : ''
const nz = (v: number) => n(v) || '0,00'

const th = 'border border-black px-1 py-0 font-normal leading-tight'
const td = 'border-b border-black px-1 py-0 text-right leading-tight tabular-nums whitespace-nowrap'

function Header({ company, title }: { company: { name: string; address: string; nip: string }; title: string }) {
  return (
    <div className="mb-2">
      <div className="text-[10px] leading-tight">
        <div>{company.name}</div>
        <div>{company.address}</div>
        <div>NIP: {company.nip}</div>
      </div>
      <h1 className="mt-2 text-lg font-normal">{title}</h1>
    </div>
  )
}

function ColTable({ title, rows }: { title: string; rows: (ColSums & { month: number })[] }) {
  return (
    <div className="mt-3">
      <div className="text-sm">{title}</div>
      <table className="w-full table-fixed border-collapse text-[9px]">
        <thead>
          <tr>
            <th className={`${th} w-8`}>Mc</th>
            {KPIR_COLUMNS.map(c => (
              <th key={c.key} className={th}>
                {c.no}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.month}>
              <td className="border-b border-black px-1 py-0 text-center leading-tight">{ROMAN[r.month - 1]}</td>
              {KPIR_COLUMNS.map(c => (
                <td key={c.key} className={td}>
                  {n(r[c.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function IncomeTable({ title, rows }: { title: string; rows: KpirSumsReport['incomeCurrent'] }) {
  return (
    <div className="mt-3 w-[60%]">
      <div className="text-sm">{title}</div>
      <table className="w-full border-collapse text-[9px]">
        <thead>
          <tr>
            <th className={th}>Miesiąc</th>
            <th className={th}>Przychód</th>
            <th className={th}>Wydatki</th>
            <th className={th}>Dochód</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.month}>
              <td className="border-b border-black px-1 py-0 leading-tight">{MONTH_NAMES[r.month - 1]}</td>
              <td className={td}>{nz(r.revenue)}</td>
              <td className={td}>{nz(r.costs)}</td>
              <td className={td}>{nz(r.income)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function KpirSumsPrint({
  report,
  company,
}: {
  report: KpirSumsReport
  company: { name: string; address: string; nip: string }
}) {
  const r = report
  const title = `Podatkowa Księga Przychodów i Rozchodów - ${MONTH_NAMES[r.month - 1]} ${r.year} Sumy`
  const a = r.annual
  const line = (label: string, v: number | string, indent = false, bold = false) => (
    <tr>
      <td className={`px-1 py-0 leading-snug ${indent ? 'pl-4' : ''} ${bold ? 'font-semibold' : ''}`}>{label}</td>
      <td className={`px-1 py-0 text-right leading-snug whitespace-nowrap tabular-nums ${bold ? 'font-semibold' : ''}`}>
        {typeof v === 'number' ? n(v) : v}
      </td>
    </tr>
  )
  return (
    <div className="bg-white text-black [print-color-adjust:exact]">
      <Header company={company} title={title} />

      <div className="flex items-start gap-8">
        <div className="flex-1">
          <div className="text-sm">Sumy miesiąca {MONTH_NAMES[r.month - 1]}</div>
          <table className="w-full border-collapse border border-black text-[10px]">
            <thead>
              <tr>
                <th className="border-b border-black px-1 text-left font-normal">Kolumna PKPiR</th>
                <th className="border-b border-black px-1 text-right font-normal">Wartość</th>
              </tr>
            </thead>
            <tbody>
              {KPIR_COLUMNS.map(c => (
                <tr key={c.key}>
                  <td className="px-1 py-0 leading-snug">
                    {c.no} - {c.label}
                  </td>
                  <td className="px-1 py-0 text-right leading-snug whitespace-nowrap tabular-nums">
                    {n(r.monthSums[c.key])}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <table className="mt-5 border border-black text-[11px]">
          <tbody>
            <tr>
              <td className="px-3 pt-2">Przychód</td>
              <td className="px-3 pt-2 text-right tabular-nums">{nz(r.box.revenue)}</td>
            </tr>
            <tr>
              <td className="border-b border-black px-3 pb-2">Wydatki</td>
              <td className="border-b border-black px-3 pb-2 text-right tabular-nums">{nz(r.box.costs)}</td>
            </tr>
            <tr>
              <td className="px-3 py-2 font-semibold">Dochód</td>
              <td className="px-3 py-2 text-right font-semibold tabular-nums">{nz(r.box.income)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <ColTable title="Sumy bieżąco" rows={r.current} />
      <IncomeTable title="Dochód bieżąco" rows={r.incomeCurrent} />
      <ColTable title="Sumy narastająco" rows={r.cumulative} />

      <div className="break-before-page">
        <Header company={company} title={title} />
      </div>
      <IncomeTable title="Dochód narastająco" rows={r.incomeCumulative} />

      <div className="mt-4 w-[80%]">
        <div className="text-sm">
          Dochód roczny (od stycznia do końca miesiąca {MONTH_NAMES[r.month - 1].toLowerCase()})
        </div>
        <table className="w-full border-collapse border border-black text-[10px]">
          <tbody>
            {line('1. Przychód (kol. 9)', a.revenue)}
            {line('2. Wartość spisu z natury na początek roku podatkowego', a.inventoryStart)}
            {line('plus wydatki na zakup towarów handlowych i materiałów (kol. 10)', a.k10, true)}
            {line('plus koszty uboczne zakupu (kol. 11)', a.k11, true)}
            {line(
              `minus wartość spisu z natury na koniec roku podatkowego${a.inventoryEndAssumed ? ' (nie wpisano – przyjęto jak na początek roku)' : ''}`,
              a.inventoryEnd,
              true,
            )}
            {line('plus kwota wydatków (kol. 14)', a.k14, true)}
            {line('Razem koszty uzyskania przychodu', nz(a.costs), true)}
            {line('3. PRZYCHÓD', nz(a.revenue))}
            {line('minus KOSZTY UZYSKANIA PRZYCHODÓW', nz(a.costs), true)}
            {line('DOCHÓD', nz(a.income), false, true)}
          </tbody>
        </table>
      </div>

      {r.zus && (
        <div className="mt-6">
          <div className="text-sm">Składki ZUS właściciela {r.year} (naliczone w programie)</div>
          <table className="w-full table-fixed border-collapse text-[9px]">
            <thead>
              <tr>
                {[
                  'Miesiąc',
                  'Podstawa',
                  'Emerytalna',
                  'Rentowa',
                  'Chorobowa',
                  'Wypadkowa',
                  'Fundusz Pracy',
                  'Razem społeczne',
                  'Zdrowotna',
                  'Razem ZUS',
                ].map(h => (
                  <th key={h} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.zus.rows.map(z => (
                <tr key={z.month}>
                  <td className="border-b border-black px-1 py-0 leading-tight">{MONTH_NAMES[z.month - 1]}</td>
                  <td className={td}>{n(z.base)}</td>
                  <td className={td}>{n(z.emerytalna)}</td>
                  <td className={td}>{n(z.rentowa)}</td>
                  <td className={td}>{n(z.chorobowa)}</td>
                  <td className={td}>{n(z.wypadkowa)}</td>
                  <td className={td}>{n(z.fp)}</td>
                  <td className={td}>{n(z.social)}</td>
                  <td className={td}>{n(z.health)}</td>
                  <td className={td}>{n(z.total)}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="px-1 py-0 leading-tight">Razem</td>
                <td className={td} />
                <td className={td}>{n(r.zus.total.emerytalna)}</td>
                <td className={td}>{n(r.zus.total.rentowa)}</td>
                <td className={td}>{n(r.zus.total.chorobowa)}</td>
                <td className={td}>{n(r.zus.total.wypadkowa)}</td>
                <td className={td}>{n(r.zus.total.fp)}</td>
                <td className={td}>{n(r.zus.total.social)}</td>
                <td className={td}>{n(r.zus.total.health)}</td>
                <td className={td}>{n(r.zus.total.total)}</td>
              </tr>
            </tbody>
          </table>
          <div className="mt-1 text-[8px]">
            Składki wg ustawień ZUS w programie (wariant, chorobowe, zdrowotna wg formy opodatkowania). Kwoty do zapłaty
            potwierdza księgowa.
          </div>
        </div>
      )}
    </div>
  )
}
