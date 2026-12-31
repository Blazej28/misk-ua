'use client'

import { Fragment, useState } from 'react'
import { CheckCircle2, ChevronDown, ChevronRight, TriangleAlert } from 'lucide-react'
import { APP_LOCALE } from '@/lib/country'
import { round2 } from '@/lib/utils'
import type { KeduDoc, KeduFile, KeduPersonRow } from '@/lib/zus/kedu-read'

/**
 * Czytelny podgląd pliku KEDU (DRA blok po bloku, RCA i RSA z listą osób, zgłoszenia) – do ekranu i wydruku.
 * Dane z parseKedu() (lib/zus/kedu-read.ts).
 */

export const KEDU_PRINT_CSS = `
  @page { size: A4 portrait; margin: 10mm; }
  .kedu-doc { break-inside: auto; }
  .kedu-doc + .kedu-doc { break-before: page; page-break-before: always; }
  .kedu-sec { break-inside: avoid; page-break-inside: avoid; }
  @media print {
    .kedu-sheet { box-shadow: none !important; border: 0 !important; padding: 0 !important; }
    .kedu-table thead { display: table-header-group; }
  }
`

const zl = (n: number | undefined) =>
  n === undefined ? '' : n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const monthName = (p: string | null) => {
  if (!p) return null
  const [y, m] = p.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1, 1))
  return d.toLocaleDateString(APP_LOCALE, { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

function PersonDetails({ p }: { p: KeduPersonRow }) {
  return (
    <div className="grid gap-x-6 gap-y-0.5 py-1 text-xs sm:grid-cols-2">
      {p.fields.map((f, i) => (
        <div key={i} className="flex justify-between gap-3 border-b border-dashed border-zinc-200 py-0.5">
          <span className="text-zinc-500">
            <span className="tabular-nums">{f.no}</span> {f.label}
          </span>
          <span className="text-right font-medium tabular-nums">{f.amount !== undefined ? zl(f.amount) : f.value}</span>
        </div>
      ))}
    </div>
  )
}

function RcaTable({ doc }: { doc: KeduDoc }) {
  const [open, setOpen] = useState<number | null>(null)
  const sum = (k: 'pensionBase' | 'social' | 'insured' | 'payer' | 'healthBase' | 'health') =>
    round2(doc.persons.reduce((s, p) => s + (p[k] ?? 0), 0))
  return (
    <div className="kedu-sec overflow-x-auto">
      <div className="mb-1 text-sm font-semibold">III. Osoby ubezpieczone ({doc.persons.length})</div>
      <table className="kedu-table w-full border-collapse text-xs">
        <thead>
          <tr className="border-y border-zinc-400 text-left">
            <th className="py-1 pr-2">Nazwisko i imię</th>
            <th className="pr-2">PESEL / dokument</th>
            <th className="pr-2">Kod tytułu</th>
            <th className="pr-2 text-right">Podstawa E i R</th>
            <th className="pr-2 text-right">Ubezpieczony</th>
            <th className="pr-2 text-right">Płatnik</th>
            <th className="pr-2 text-right">Społeczne razem</th>
            <th className="pr-2 text-right">Podstawa zdrow.</th>
            <th className="text-right">Zdrowotna</th>
          </tr>
        </thead>
        <tbody>
          {doc.persons.map((p, i) => (
            <Fragment key={i}>
              <tr
                className="cursor-pointer border-b border-zinc-200 hover:bg-zinc-50 print:cursor-auto"
                onClick={() => setOpen(open === i ? null : i)}
              >
                <td className="py-1 pr-2">
                  <span className="inline-flex items-center gap-1">
                    <span className="print:hidden">
                      {open === i ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                    </span>
                    {p.name}
                  </span>
                </td>
                <td className="pr-2 tabular-nums">{p.id}</td>
                <td className="pr-2 tabular-nums">{p.titleCode}</td>
                <td className="pr-2 text-right tabular-nums">{zl(p.pensionBase)}</td>
                <td className="pr-2 text-right tabular-nums">{zl(p.insured)}</td>
                <td className="pr-2 text-right tabular-nums">{zl(p.payer)}</td>
                <td className="pr-2 text-right font-medium tabular-nums">{zl(p.social)}</td>
                <td className="pr-2 text-right tabular-nums">{zl(p.healthBase)}</td>
                <td className="text-right font-medium tabular-nums">{zl(p.health)}</td>
              </tr>
              {open === i && (
                <tr className="print:hidden">
                  <td colSpan={9} className="bg-zinc-50 px-2">
                    <PersonDetails p={p} />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
          <tr className="border-t-2 border-zinc-500 font-semibold">
            <td className="py-1 pr-2" colSpan={3}>
              Razem
            </td>
            <td className="pr-2 text-right tabular-nums">{zl(sum('pensionBase'))}</td>
            <td className="pr-2 text-right tabular-nums">{zl(sum('insured'))}</td>
            <td className="pr-2 text-right tabular-nums">{zl(sum('payer'))}</td>
            <td className="pr-2 text-right tabular-nums">{zl(sum('social'))}</td>
            <td className="pr-2 text-right tabular-nums">{zl(sum('healthBase'))}</td>
            <td className="text-right tabular-nums">{zl(sum('health'))}</td>
          </tr>
        </tbody>
      </table>
      <p className="mt-1 text-[11px] text-zinc-500 print:hidden">
        Kliknij osobę, żeby zobaczyć wszystkie pola jej bloku.
      </p>
    </div>
  )
}

function RsaTable({ doc }: { doc: KeduDoc }) {
  return (
    <div className="kedu-sec overflow-x-auto">
      <div className="mb-1 text-sm font-semibold">III. Świadczenia i przerwy ({doc.persons.length})</div>
      <table className="kedu-table w-full border-collapse text-xs">
        <thead>
          <tr className="border-y border-zinc-400 text-left">
            <th className="py-1 pr-2">Nazwisko i imię</th>
            <th className="pr-2">PESEL / dokument</th>
            <th className="pr-2">Kod tytułu</th>
            <th className="pr-2">Świadczenie / przerwa</th>
            <th className="pr-2">Od – do</th>
            <th className="pr-2 text-right">Dni</th>
            <th className="text-right">Kwota</th>
          </tr>
        </thead>
        <tbody>
          {doc.persons.map((p, i) => (
            <tr key={i} className="border-b border-zinc-200">
              <td className="py-1 pr-2">{p.name}</td>
              <td className="pr-2 tabular-nums">{p.id}</td>
              <td className="pr-2 tabular-nums">{p.titleCode}</td>
              <td className="pr-2">
                <span className="tabular-nums">{p.code}</span>
                {p.codeLabel ? ` – ${p.codeLabel}` : ''}
              </td>
              <td className="pr-2 tabular-nums">
                {p.from} – {p.to}
              </td>
              <td className="pr-2 text-right tabular-nums">{p.days ?? ''}</td>
              <td className="text-right tabular-nums">{zl(p.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function DocView({ doc }: { doc: KeduDoc }) {
  const p = doc.payer
  const sections = doc.sections.filter(s => s.block !== 'II')
  const toPay = doc.type === 'DRA' ? doc.sections.flatMap(s => s.fields).find(f => f.no === 'IX.02')?.amount : undefined
  return (
    <section className="kedu-doc space-y-3 rounded-lg border bg-white p-4 text-zinc-900 shadow-sm">
      <header className="flex flex-wrap items-start justify-between gap-2 border-b pb-2">
        <div>
          <h2 className="text-base font-bold">{doc.title}</h2>
          <p className="text-xs text-zinc-600">
            {doc.period && <>za {monthName(doc.period)} · </>}
            {doc.number && (
              <>
                nr {doc.number}
                {doc.number !== '01' ? ' (korekta)' : ''} ·{' '}
              </>
            )}
            {doc.filledOn && <>wypełniono {doc.filledOn}</>}
          </p>
        </div>
        {toPay !== undefined && (
          <div className="text-right">
            <div className="text-xs text-zinc-600">Kwota do zapłaty</div>
            <div className="text-lg font-bold tabular-nums">{zl(toPay)} zł</div>
          </div>
        )}
      </header>
      <div className="kedu-sec text-xs">
        <div className="mb-1 text-sm font-semibold">II. Płatnik składek</div>
        <div className="grid gap-x-6 sm:grid-cols-2">
          {p.name && (
            <div>
              Nazwa: <b>{p.name}</b>
            </div>
          )}
          {p.person && p.person !== p.name && (
            <div>
              Nazwisko i imię: <b>{p.person}</b>
            </div>
          )}
          {p.nip && (
            <div>
              NIP: <b className="tabular-nums">{p.nip}</b>
            </div>
          )}
          {p.regon && (
            <div>
              REGON: <b className="tabular-nums">{p.regon}</b>
            </div>
          )}
          {p.pesel && (
            <div>
              PESEL: <b className="tabular-nums">{p.pesel}</b>
            </div>
          )}
        </div>
      </div>
      {sections.map((s, si) => (
        <Fragment key={s.block}>
          {si === 1 && doc.type === 'RCA' && doc.persons.length > 0 && <RcaTable doc={doc} />}
          {si === 1 && doc.type === 'RSA' && doc.persons.length > 0 && <RsaTable doc={doc} />}
          <div className="kedu-sec">
            <div className="mb-1 text-sm font-semibold">{s.title}</div>
            <div className="grid gap-x-6 text-xs sm:grid-cols-2">
              {s.fields.map((f, i) => (
                <div key={i} className="flex justify-between gap-3 border-b border-dashed border-zinc-200 py-0.5">
                  <span className="text-zinc-600">
                    <span className="tabular-nums text-zinc-400">{f.no}</span>{' '}
                    {f.label === 'pole' ? <i>pole formularza</i> : f.label}
                  </span>
                  <span className="text-right font-medium tabular-nums">
                    {f.amount !== undefined ? `${zl(f.amount)} zł` : f.value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </Fragment>
      ))}
    </section>
  )
}

export function KeduView({ file, fileName }: { file: KeduFile; fileName?: string }) {
  const counts = file.documents.reduce<Record<string, number>>((a, d) => ((a[d.type] = (a[d.type] ?? 0) + 1), a), {})
  return (
    <div className="kedu-sheet space-y-4">
      <style>{KEDU_PRINT_CSS}</style>
      <div className="rounded-lg border bg-white p-4 text-sm text-zinc-900 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="font-semibold">{fileName ?? 'Plik KEDU'}</div>
            <div className="text-xs text-zinc-600">
              {Object.entries(counts)
                .map(([t, n]) => `${n}× ${t}`)
                .join(', ')}
              {file.program && <> · program: {file.program}</>}
            </div>
          </div>
          {file.toPay !== null && (
            <div className="text-right">
              <div className="text-xs text-zinc-600">Do zapłaty w ZUS (z DRA)</div>
              <div className="text-xl font-bold tabular-nums">{zl(file.toPay)} zł</div>
            </div>
          )}
        </div>
        {file.checks.length > 0 && (
          <ul className="mt-3 space-y-1 text-xs">
            {file.checks.map((c, i) => (
              <li key={i} className={`flex items-start gap-1.5 ${c.ok ? 'text-emerald-700' : 'text-amber-700'}`}>
                {c.ok ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                ) : (
                  <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                )}
                {c.text}
              </li>
            ))}
          </ul>
        )}
      </div>
      {file.documents.map((d, i) => (
        <DocView key={i} doc={d} />
      ))}
    </div>
  )
}
