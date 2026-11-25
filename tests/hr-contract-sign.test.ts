import { describe, it, expect } from 'vitest'
import { contractUpdate, dueSignatureReminder, matchWorker, signatureReminderMessage } from '@/lib/hr/contracts/sign'
import { toHrReading } from '@/lib/hr/contracts/ai'

const workers = [
  { id: 'a', first_name: 'Jan', last_name: 'Kowalski', pesel: '90010112345', contract_number: 'UZ/1/2026' },
  { id: 'b', first_name: 'Anna', last_name: 'Kowalska', pesel: null, contract_number: 'UZ/2/2026' },
  { id: 'c', first_name: 'Ołeksandr', last_name: 'Popov', pesel: null, contract_number: null },
  { id: 'd', first_name: 'Piotr', last_name: 'Nowak-Łęcki', pesel: null, contract_number: null },
  { id: 'e', first_name: 'Adam', last_name: 'Nowak', pesel: null, contract_number: null },
  { id: 'f', first_name: 'Ewa', last_name: 'Nowak', pesel: null, contract_number: null },
]

describe('dopasowanie umowy do osoby', () => {
  it('PESEL jest pewny', () => {
    expect(matchWorker({ pesel: '90010112345', first_name: 'Jan', last_name: 'Kowalski' }, workers)).toMatchObject({ worker_id: 'a', sure: true, reason: 'PESEL' })
  })
  it('PESEL z innym nazwiskiem wymaga potwierdzenia', () => {
    expect(matchWorker({ pesel: '90010112345', first_name: 'Anna', last_name: 'Kowalska' }, workers)).toMatchObject({ worker_id: 'a', sure: false })
  })
  it('numer umowy, bez względu na spacje i wielkość liter', () => {
    expect(matchWorker({ contract_number: 'uz 2 / 2026' }, workers)).toMatchObject({ worker_id: 'b', sure: true })
  })
  it('imię i nazwisko bez polskich znaków, nazwisko dwuczłonowe', () => {
    expect(matchWorker({ first_name: 'PIOTR', last_name: 'Nowak-Lecki' }, workers)).toMatchObject({ worker_id: 'd', sure: true })
    expect(matchWorker({ first_name: 'Oleksandr', last_name: 'Popov' }, workers)).toMatchObject({ worker_id: 'c', sure: true })
  })
  it('inna pisownia (transliteracja) jest niepewna', () => {
    expect(matchWorker({ first_name: 'Oleksandr', last_name: 'Popow' }, workers)).toMatchObject({ worker_id: 'c', sure: false })
  })
  it('samo nazwisko kilku osób = brak dopasowania', () => {
    expect(matchWorker({ last_name: 'Nowak' }, workers).worker_id).toBeNull()
    expect(matchWorker({ first_name: 'Ewa', last_name: 'Nowak' }, workers)).toMatchObject({ worker_id: 'f', sure: true })
  })
  it('nazwa pliku jako ostatnia podpowiedź', () => {
    expect(matchWorker({ file_name: 'umowa_kowalska_2026.pdf' }, workers)).toMatchObject({ worker_id: 'b', sure: false })
    expect(matchWorker({ file_name: 'skan001.pdf' }, workers).worker_id).toBeNull()
  })
})

describe('dane umowy do kartoteki', () => {
  const cur = { contract_number: 'UZ/1/2026', contract_date: null, contract_start: '2026-10-01', contract_end: null, hourly_rate: 31.4 }
  it('nowsza umowa nadpisuje numer, daty i stawkę', () => {
    const r = contractUpdate(cur, { contract_number: 'UZ/9/2026', contract_date: '2026-11-20', contract_start: '2026-12-01', contract_end: '2027-05-31', hourly_rate: 32 })
    expect(r.older).toBe(false)
    expect(r.update).toEqual({ contract_number: 'UZ/9/2026', contract_date: '2026-11-20', contract_start: '2026-12-01', contract_end: '2027-05-31', hourly_rate: 32 })
  })
  it('starsza umowa uzupełnia tylko puste pola', () => {
    const r = contractUpdate(cur, { contract_number: 'UZ/0/2025', contract_date: '2025-01-02', contract_start: '2025-01-02', contract_end: '2025-12-31', hourly_rate: 28 })
    expect(r.older).toBe(true)
    expect(r.update).toEqual({ contract_date: '2025-01-02', contract_end: '2025-12-31' })
  })
  it('brak daty rozpoczęcia = data zawarcia', () => {
    expect(contractUpdate({}, { contract_date: '2026-11-03' }).update).toEqual({ contract_date: '2026-11-03', contract_start: '2026-11-03' })
  })
})

describe('przypomnienia o podpisie', () => {
  const now = Date.parse('2026-11-24T07:00:00Z')
  it('co 3 dni, dopóki nie ma skanu', () => {
    expect(dueSignatureReminder({ contract_sign_status: 'to_sign', contract_sign_since: '2026-11-23T07:00:00Z' }, now)).toBe(false)
    expect(dueSignatureReminder({ contract_sign_status: 'to_sign', contract_sign_since: '2026-11-21T07:30:00Z' }, now)).toBe(true)
    expect(dueSignatureReminder({ contract_sign_status: 'signed', contract_sign_since: '2026-11-01T00:00:00Z', contract_sign_reminder_sent_at: '2026-11-22T07:00:00Z' }, now)).toBe(false)
    expect(dueSignatureReminder({ contract_sign_status: 'scanned', contract_sign_since: '2026-11-01T00:00:00Z' }, now)).toBe(false)
    expect(dueSignatureReminder({ contract_sign_status: null }, now)).toBe(false)
  })
  it('treść zbiorcza z podziałem na „do podpisu” i „bez skanu”', () => {
    const m = signatureReminderMessage([
      { first_name: 'Jan', last_name: 'Kowalski', contract_sign_status: 'to_sign' },
      { first_name: 'Anna', last_name: 'Kowalska', contract_sign_status: 'to_sign' },
      { first_name: 'Ewa', last_name: 'Nowak', contract_sign_status: 'signed' },
    ])
    expect(m.title).toBe('3 umowy czekają na podpis lub skan')
    expect(m.body).toContain('Do podpisu przez pracownika i właściciela: Jan Kowalski, Anna Kowalska.')
    expect(m.body).toContain('bez skanu w programie: Ewa Nowak.')
    expect(signatureReminderMessage(Array(5).fill({ first_name: 'A', last_name: 'B', contract_sign_status: 'to_sign' })).title).toBe('5 umów czeka na podpis lub skan')
  })
})

describe('odczyt AI dokumentu kadrowego', () => {
  it('zajęcie komornicze jest zawsze ważne, z terminem i krokami', () => {
    const r = toHrReading({
      doc_kind: 'garnishment',
      is_contract: false,
      first_name: 'Jan',
      last_name: 'Kowalski',
      pesel: '900101-12345',
      summary: 'Zajęcie wynagrodzenia, Komornik Sądowy, sygn. KM 123/26, dług 12 400 zł.',
      actions: ['Odpowiedz komornikowi w 7 dni', 'Potrącaj z zachowaniem kwoty wolnej'],
      deadline: '2026-12-01',
      important: false,
      signatures: 'none',
      confidence: 0.9,
    })!
    expect(r.important).toBe(true)
    expect(r.pesel).toBe('90010112345')
    expect(r.deadline).toBe('2026-12-01')
    expect(r.actions).toHaveLength(2)
    expect(r.is_contract).toBe(false)
  })
  it('umowa: podpisy obu stron, zła data końca jest odrzucana', () => {
    const r = toHrReading({ doc_kind: 'contract', contract_start: '2026-12-01', contract_end: '2026-11-01', signatures: 'both', hourly_rate: 31.4, deadline: 'jutro' })!
    expect(r.is_contract).toBe(true)
    expect(r.signed_by_both).toBe(true)
    expect(r.contract_end).toBeNull()
    expect(r.deadline).toBeNull()
    expect(r.important).toBe(false)
  })
  it('nieznany rodzaj = inny', () => {
    expect(toHrReading({ doc_kind: 'faktura' })!.doc_kind).toBe('other')
  })
})

describe('generator umowy zlecenia', async () => {
  const fs = await import('fs')
  const path = await import('path')
  const { buildContractPdf, contractBlocks, formatAddress, isFemale, nextContractNumber, DEFAULT_SUBJECT } = await import('@/lib/hr/contracts/generator')
  const dir = path.resolve(__dirname, '../lib/hr/contracts/fonts')
  const fonts = { regular: fs.readFileSync(path.join(dir, 'LiberationSans-Regular.ttf')), bold: fs.readFileSync(path.join(dir, 'LiberationSans-Bold.ttf')) }
  const data = {
    number: 'UZ 3/2026',
    contract_date: '2026-11-24',
    place: 'Łódź',
    company: { name: 'FIRMA TESTOWA', address: formatAddress('ul. Długa 5, Łódź, 90-001'), nip: '1234567890', representative: 'Jan Nowak' },
    worker: { first_name: 'Żaneta', last_name: 'Gąsior', address: 'ul. Źródlana 1, 90-002 Łódź', pesel: '90010112347' },
    subject: DEFAULT_SUBJECT,
    start: '2026-12-01',
    end: null,
    hourly_rate: null,
    payment: 'cash' as const,
    payment_days: 7,
  }

  it('kolejny numer, adres i płeć z PESEL', () => {
    expect(nextContractNumber(['UZ 5/2025', 'UZ 2/2026', 'UZ/11/2026', null], 2026)).toBe('UZ 12/2026')
    expect(nextContractNumber([], 2027)).toBe('UZ 1/2027')
    expect(formatAddress('ul. Juliusza Słowackiego 60, Piotrków Trybunalski, 97-300')).toBe('ul. Juliusza Słowackiego 60, 97-300 Piotrków Trybunalski')
    expect(isFemale('90010112347')).toBe(true)
    expect(isFemale('90010112356')).toBe(false)
  })
  it('treść dla kobiety i umowy bezterminowej', () => {
    const text = JSON.stringify(contractBlocks(data))
    expect(text).toContain('a Panią ')
    expect(text).toContain('zamieszkałą')
    expect(text).toContain('na czas nieokreślony od dnia')
  })
  it('PDF ma zawsze jedną stronę, także przy bardzo długim przedmiocie umowy', async () => {
    const short = await buildContractPdf(data, fonts)
    expect(short.pages).toBe(1)
    const long = await buildContractPdf({ ...data, subject: 'montaż płyt gipsowo-kartonowych, malowanie, '.repeat(40), hourly_rate: 31.4, payment: 'transfer' }, fonts)
    expect(long.pages).toBe(1)
    expect(long.fontSize).toBeLessThan(short.fontSize)
  })
})

describe('kto może generować i wgrywać umowy', async () => {
  const { effectivePermissions } = await import('@/lib/team')
  it('właściciel, administrator, kadry i księgowa mają dostęp do Kadr (generator, wgrywanie, podpisy)', () => {
    expect(effectivePermissions('company_owner')).toContain('hr')
    expect(effectivePermissions('company_owner', [])).toContain('hr')
    expect(effectivePermissions('hr')).toContain('hr')
    expect(effectivePermissions('company_admin')).toContain('hr')
    expect(effectivePermissions('accountant')).toContain('hr')
    expect(effectivePermissions('invoicer')).not.toContain('hr')
  })
  it('generator i wgrywanie sprawdzają uprawnienie Kadry', async () => {
    const fs = await import('fs')
    for (const r of ['app/api/hr/contracts/generate/route.ts', 'app/api/hr/attendance/documents/bulk/route.ts', 'app/api/hr/contracts/signature/route.ts']) {
      expect(fs.readFileSync(r, 'utf8')).toContain('requireHrAccess')
    }
  })
})

describe('data umowy na karcie dokumentu', () => {
  it('umowa: datą jest koniec umowy, nie termin zgłoszenia do ZUS, i nie trafia do „Do obsługi”', () => {
    const r = toHrReading({
      doc_kind: 'contract',
      contract_start: '2026-07-22',
      contract_end: '2026-12-31',
      deadline: '2026-07-29',
      important: true,
      actions: ['Zgłoś zleceniobiorcę do ZUS w 7 dni'],
    })!
    expect(r.deadline).toBe('2026-12-31')
    expect(r.important).toBe(false)
    expect(r.actions).toHaveLength(1)
  })
  it('umowa bezterminowa nie ma daty, pismo komornicze zachowuje swój termin', () => {
    expect(toHrReading({ doc_kind: 'contract', contract_start: '2026-07-22', deadline: '2026-07-29' })!.deadline).toBeNull()
    expect(toHrReading({ doc_kind: 'garnishment', deadline: '2026-12-01', contract_end: '2027-01-01' })!).toMatchObject({ deadline: '2026-12-01', important: true })
  })
})
