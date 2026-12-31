import { plDate } from '@/lib/hr/attendance/calendar'
import { fmtHours, type DayRow } from '@/lib/hr/attendance/schedule'
import { fmtMoney, type BillResult } from '@/lib/hr/attendance/bill'
import { amountToWords } from '@/lib/hr/attendance/words'
import { fullName, type Worker } from '@/lib/hr/attendance/types'

export const PRINT_CSS = `
        @page { size: A4 portrait; margin: 10mm; }
        .a4-sheet { width: 190mm; min-height: 270mm; margin: 0 auto; background: white; color: #111; padding: 8mm; box-shadow: 0 1px 4px rgba(0,0,0,.15); }
        .a4-sheet table { border-collapse: collapse; width: 100%; }
        @media print {
          .a4-sheet { width: auto; min-height: 0; padding: 0; box-shadow: none; break-after: page; page-break-after: always; }
          .a4-sheet:last-of-type { break-after: auto; page-break-after: auto; }
          .attendance-print { gap: 0 !important; }
          .attendance-print > * + * { margin-top: 0 !important; }
        }
      `

/** Kartki A4 do druku: lista obecności (układ jak w dotychczasowych wzorach) i rachunek do umowy zlecenia. */

const cell = 'border border-neutral-500 px-1.5 py-[3px]'
const dash = (d: DayRow) => (d.kind === 'outside_contract' ? '–' : 'x')

export function AttendanceSheet({
  worker,
  days,
  total,
  maxDaily,
  monthName,
  employer,
}: {
  worker: Worker
  days: DayRow[]
  total: number
  maxDaily: number
  monthName: string
  employer: string
}) {
  const uop = worker.contract_type === 'employment_contract'
  return (
    <section className="a4-sheet text-[10.5px] leading-tight">
      <h2 className="mb-2 text-center text-[15px] font-bold tracking-wide">
        LISTA OBECNOŚCI – {monthName.toUpperCase()}
      </h2>
      <table className="mb-2">
        <tbody>
          <tr>
            <td className={`${cell} w-[24%] font-semibold`}>Imię i nazwisko:</td>
            <td className={`${cell} w-[34%] font-semibold`}>{fullName(worker)}</td>
            <td className={`${cell} w-[14%] font-semibold`}>Stanowisko:</td>
            <td className={cell}>{worker.position ?? ''}</td>
          </tr>
          <tr>
            <td className={`${cell} font-semibold`}>{uop ? 'Pracodawca:' : 'Zleceniodawca:'}</td>
            <td className={cell}>{employer}</td>
            <td className={`${cell} font-semibold`}>Miesiąc:</td>
            <td className={cell}>{monthName}</td>
          </tr>
        </tbody>
      </table>
      <table>
        <thead>
          <tr className="bg-[#1F4E78] text-center text-white [print-color-adjust:exact] [-webkit-print-color-adjust:exact]">
            <th className={`${cell} w-[13%]`}>Data</th>
            <th className={`${cell} w-[12%]`}>Dzień tygodnia</th>
            <th className={`${cell} w-[10%]`}>Godzina rozpoczęcia</th>
            <th className={`${cell} w-[10%]`}>Godzina zakończenia</th>
            <th className={`${cell} w-[8%]`}>Liczba godzin</th>
            <th className={cell}>Status / uwagi</th>
            <th className={`${cell} w-[13%]`}>Podpis</th>
          </tr>
        </thead>
        <tbody>
          {days.map(d => {
            const off = d.kind !== 'work'
            return (
              <tr
                key={d.date}
                className={off ? 'bg-[#E7E6E6] [print-color-adjust:exact] [-webkit-print-color-adjust:exact]' : ''}
                style={{ height: '6.1mm' }}
              >
                <td className={`${cell} text-center`}>{d.date.split('-').reverse().join('.')}</td>
                <td className={cell}>{d.weekday}</td>
                <td className={`${cell} text-center`}>{off ? dash(d) : d.from}</td>
                <td className={`${cell} text-center`}>{off ? dash(d) : d.to}</td>
                <td className={`${cell} text-center`}>{off ? dash(d) : fmtHours(d.hours)}</td>
                <td className={cell}>{d.label}</td>
                <td className={`${cell} text-center`}>{off ? dash(d) : ''}</td>
              </tr>
            )
          })}
          <tr className="font-bold">
            <td colSpan={4} className={`${cell} text-right`}>
              RAZEM:
            </td>
            <td className={`${cell} text-center`}>{fmtHours(total)}</td>
            <td colSpan={2} className={cell} />
          </tr>
        </tbody>
      </table>
      <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-0.5">
        <div>
          Planowana liczba godzin: <b>{fmtHours(total)}</b>
        </div>
        <div>
          Maksymalna liczba godzin dziennie: <b>{maxDaily}</b>
        </div>
      </div>
      <p className="mt-2">Oświadczam, że powyższe dane są zgodne ze stanem faktycznym.</p>
      <div className="mt-10 grid grid-cols-2 gap-10 text-center text-[10px] text-neutral-600">
        <div className="border-t border-dotted border-neutral-500 pt-1">
          {uop ? 'podpis pracownika' : 'podpis zleceniobiorcy'}
        </div>
        <div className="border-t border-dotted border-neutral-500 pt-1">podpis osoby zatwierdzającej</div>
      </div>
    </section>
  )
}

export function BillSheet({
  worker,
  bill,
  number,
  issue,
  place,
  employer,
  employerAddress,
}: {
  worker: Worker
  bill: BillResult
  number: string
  issue: string
  place: string
  employer: string
  employerAddress: string
}) {
  const lines: [string, number][] = [
    ['BRUTTO:', bill.gross],
    ['Składki ubezpieczeniowe płacone przez pracownika:', bill.zus],
    ['Koszt uzyskania:', bill.costs],
    ['Wpłata pracodawcy do PPK:', bill.ppkEmployer],
    ['Podstawa opodatkowania:', bill.taxBase],
    ['Kwota podatku:', bill.tax],
    ['Składka na ubezpieczenie zdrowotne (odliczana od podatku):', bill.healthDeductible],
    ['Ulga podatkowa:', bill.relief],
    ['Zaliczka na podatek:', bill.advance],
    ['NETTO:', bill.net],
    ['Składka na ubezpieczenie zdrowotne (nieodliczana od podatku):', bill.health],
    ['Wpłata pracownika do PPK:', bill.ppkEmployee],
    ['Dodatki nieopodatkowane:', bill.allowances],
    ['Potrącenia:', bill.deductions],
    ['DO WYPŁATY:', bill.toPay],
  ]
  const contractDate = worker.contract_date ? plDate(worker.contract_date) : ''
  const dzielo = worker.contract_type === 'task_order'
  const party = dzielo ? 'Wykonawca' : 'Zleceniobiorca'
  return (
    <section className="a4-sheet text-[12px] leading-snug">
      <div className="text-right">
        {place ? `${place}, ` : ''}
        {plDate(issue)}
      </div>
      <h2 className="mt-6 text-center text-[17px] font-bold tracking-widest">RACHUNEK</h2>
      <div className="text-center">
        numer {number} z dnia {plDate(issue)}
      </div>

      <div className="mt-6 font-semibold">{party}:</div>
      <div className="pl-6">
        <div className="font-semibold">{fullName(worker)}</div>
        <div>
          imię ojca: {worker.father_name ?? ''}, imię matki: {worker.mother_name ?? ''}
        </div>
        <div>
          data i miejsce urodzenia: {worker.birth_date ? plDate(worker.birth_date) : ''}
          {worker.birth_place ? `, ${worker.birth_place}` : ''}
        </div>
        <div>PESEL: {worker.pesel ?? ''}</div>
        <div>miejsce zamieszkania: {worker.address ?? ''}</div>
      </div>
      <div className="mt-3 font-semibold">Dla:</div>
      <div className="pl-6">
        <div>{employer}</div>
        <div>{employerAddress}</div>
      </div>
      <div className="mt-3 font-semibold">
        {dzielo ? 'Za wykonanie dzieła zgodnie z:' : 'Za wykonane prace zgodnie z:'}
      </div>
      <div className="pl-6">
        <div>
          umową numer {worker.contract_number ?? '……………'} (
          {dzielo ? 'umowa o dzieło' : 'umowa zlecenie, na czas określony'})
        </div>
        <div>z dnia {contractDate}</div>
      </div>
      <div className="mt-3">
        <b>Kwota: {fmtMoney(bill.toPay)}</b> (słownie: {amountToWords(bill.toPay)}) грн
      </div>
      <div className="mt-10 flex justify-end">
        <div className="w-72 border-t border-dotted border-neutral-500 pt-1 text-center text-[10px] text-neutral-600">
          (podpis wystawcy)
        </div>
      </div>

      <div className="mt-6 font-semibold">Obliczenia dla celów podatkowych:</div>
      <table className="mt-1 w-[75%] text-[11.5px]">
        <tbody>
          {lines.map(([label, v], i) => (
            <tr key={label}>
              <td className="py-[1px] pl-3 pr-2 align-top">
                {i + 1}. {label}
              </td>
              <td className="whitespace-nowrap py-[1px] text-right align-bottom tabular-nums">{fmtMoney(v)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-6">
        Zapłacono gotówką: {fmtMoney(bill.toPay)} (słownie: {amountToWords(bill.toPay)}) грн
      </div>
      <div className="mt-12 flex justify-end">
        <div className="w-72 border-t border-dotted border-neutral-500 pt-1 text-center text-[10px] text-neutral-600">
          (data i podpis {dzielo ? 'wykonawcy' : 'zleceniobiorcy'})
        </div>
      </div>
    </section>
  )
}
