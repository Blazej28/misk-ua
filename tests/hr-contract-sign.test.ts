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

describe('generator umów z szablonów', async () => {
  const fs = await import('fs')
  const path = await import('path')
  const { buildContractPdf } = await import('@/lib/hr/contracts/generator')
  const T = await import('@/lib/hr/contracts/templates')
  const dir = path.resolve(__dirname, '../lib/hr/contracts/fonts')
  const fonts = { regular: fs.readFileSync(path.join(dir, 'LiberationSans-Regular.ttf')), bold: fs.readFileSync(path.join(dir, 'LiberationSans-Bold.ttf')) }
  const data = {
    kind: 'civil_law' as const,
    number: 'UZ 3/2026',
    contract_date: '2026-11-24',
    place: 'Łódź',
    company: { name: 'FIRMA TESTOWA', address: T.formatAddress('ul. Długa 5, Łódź, 90-001'), nip: '1234567890', representative: 'Jan Nowak' },
    worker: { first_name: 'Żaneta', last_name: 'Gąsior', address: 'ul. Źródlana 1, 90-002 Łódź', pesel: '90010112347' },
    subject: T.DEFAULT_SUBJECT,
    start: '2026-12-01',
    end: null,
    hourly_rate: null,
    payment: 'cash' as const,
    payment_days: 7,
  }
  const head = { name: data.company.name, address: data.company.address, nip: data.company.nip, title: 'Umowa' }
  const fill = (body: string, d: { worker: { pesel: string | null } } & Record<string, unknown>) => T.fillTemplate(body, T.contractValues(d as never), T.isFemale(d.worker.pesel))

  it('kolejny numer osobno dla zleceń i umów o pracę, adres i płeć z PESEL', () => {
    expect(T.nextContractNumber(['UZ 5/2025', 'UZ 2/2026', 'UZ/11/2026', null], 2026)).toBe('UZ 12/2026')
    expect(T.nextContractNumber([], 2027)).toBe('UZ 1/2027')
    expect(T.nextContractNumber(['UZ 7/2026', 'UoP 2/2026'], 2026, 'employment_contract')).toBe('UoP 3/2026')
    expect(T.nextContractNumber(['UZ 7/2026', 'UoP 2/2026'], 2026, 'civil_law')).toBe('UZ 8/2026')
    expect(T.formatAddress('ul. Juliusza Słowackiego 60, Piotrków Trybunalski, 97-300')).toBe('ul. Juliusza Słowackiego 60, 97-300 Piotrków Trybunalski')
    expect(T.isFemale('90010112347')).toBe(true)
    expect(T.isFemale('90010112356')).toBe(false)
  })

  it('umowa zlecenie: dane wstawione, forma żeńska, bezterminowo, RODO z osobnym podpisem', () => {
    const text = fill(T.builtinTemplate('civil_law').body, data)
    expect(text).toContain('a Panią **Żaneta Gąsior**')
    expect(text).toContain('zamieszkałą')
    expect(text).toContain('na czas nieokreślony od dnia 01.12.2026')
    expect(text).toContain('NIP 1234567890')
    expect(text).toContain('Klauzula informacyjna RODO')
    expect(text).not.toMatch(/\{\{/)
    const blocks = T.parseContract(text)
    const signs = blocks.filter(b => b.kind === 'signatures')
    expect(signs).toHaveLength(2)
    expect(signs[1]).toEqual({ kind: 'signatures', left: 'Data i czytelny podpis Zleceniobiorcy' })
  })

  it('umowa o pracę: okres próbny, stanowisko, wynagrodzenie słownie, wymagane elementy art. 29 KP', () => {
    const d = { ...data, kind: 'employment_contract' as const, worker: { ...data.worker, pesel: '90010112356', first_name: 'Jan' }, employment_kind: 'trial' as const, end: '2027-02-28', position: 'pomocnik budowlany', salary: 5000, payment: 'transfer' as const }
    const text = fill(T.builtinTemplate('employment_contract').body, d)
    expect(text).toContain('na okres próbny od dnia 01.12.2026 do dnia 28.02.2027')
    expect(text).toContain('a Panem **Jan Gąsior**')
    expect(text).toContain('pomocnik budowlany')
    expect(text).toContain('5000,00 zł brutto (słownie: pięć tysięcy 00/100 zł)')
    expect(text).toContain('Dzień rozpoczęcia pracy')
    expect(text).toContain('Wymiar czasu pracy')
    expect(text).toContain('na rachunek płatniczy wskazany przez Pracownika')
    expect(text).toContain('10 lat')
    expect(T.trialTooLong('2026-12-01', '2027-02-28')).toBe(false)
    expect(T.trialTooLong('2026-12-01', '2027-03-01')).toBe(true)
  })

  it('brakujące dane: pola użyte w treści i puste są zgłaszane, w umowie zostaje miejsce „……”', () => {
    const v = T.contractValues({ ...data, worker: { ...data.worker, pesel: null, address: null } } as never)
    const body = T.builtinTemplate('civil_law').body
    expect(T.missingFields(body, v)).toEqual(['Adres osoby', 'PESEL osoby'])
    expect(T.fillTemplate(body, v, false)).toContain(`PESEL: ${T.BLANK}`)
    expect(T.missingFields('{{pracownik}}', T.contractValues({ ...data, worker: { first_name: '', last_name: '', address: null, pesel: null } } as never))).toEqual(['Imię i nazwisko osoby'])
    expect(T.missingFields(body, T.contractValues(data as never))).toEqual([])
  })

  it('własna treść: nieznane pola zostają i są zgłaszane, znaczniki zamieniają się na bloki', () => {
    expect(T.unknownFields('Ala {{pracownik}} {{psel}} {{zrobił/zrobiła}}')).toEqual(['psel'])
    const text = T.fillTemplate('# Tytuł\n## § 1\n1. Punkt **{{pracownik}}**\n> drobny\n[NOWA STRONA]\n[PODPISY: A | B]', T.contractValues(data as never), true)
    const blocks = T.parseContract(text)
    expect(blocks.map(b => b.kind)).toEqual(['title', 'heading', 'item', 'para', 'page', 'signatures'])
    expect(blocks[2]).toMatchObject({ label: '1.', segs: [{ t: 'Punkt ' }, { t: 'Żaneta Gąsior', b: true }] })
  })

  it('PDF: krótka umowa na jednej stronie, długa przechodzi na kolejne strony', async () => {
    const short = await buildContractPdf(fill('# Umowa\nKrótka treść {{pracownik}}.\n[PODPISY: A | B]', data), head, fonts)
    expect(short.pages).toBe(1)
    const zl = await buildContractPdf(fill(T.builtinTemplate('civil_law').body, data), head, fonts)
    expect(zl.pages).toBeGreaterThanOrEqual(1)
    expect(zl.pages).toBeLessThanOrEqual(2)
    const long = await buildContractPdf(fill(T.builtinTemplate('civil_law').body, { ...data, subject: 'montaż płyt gipsowo-kartonowych, malowanie, '.repeat(120) }), head, fonts)
    expect(long.pages).toBeGreaterThan(1)
    expect(long.fontSize).toBe(10)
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
    for (const r of ['app/api/hr/contracts/generate/route.ts', 'app/api/hr/contracts/templates/route.ts', 'app/api/hr/attendance/documents/bulk/route.ts', 'app/api/hr/contracts/signature/route.ts']) {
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
