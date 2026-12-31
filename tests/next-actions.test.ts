import { describe, expect, it } from 'vitest'
import {
  availableActions,
  detectKind,
  insurerIn,
  numberIn,
  personIn,
  projectIn,
  rankActions,
} from '@/lib/documents/next-actions-core'
import { mailCommandFor } from '@/lib/si-msk/commands-core'
import { normalizeText as n } from '@/lib/whatsapp/router'

const all = {
  canInvoice: true,
  canProtocols: true,
  canHr: true,
  canPolicies: true,
  canFolders: true,
  canProjects: true,
  inMail: true,
  allPdf: true,
  allReadable: true,
  many: false,
}

describe('„Co z tym zrobić?” – rozpoznanie rodzaju (UA)', () => {
  it('страхові документи з листа', () => {
    for (const name of ['Поліс ОСЦПВ 2027.pdf', 'Договір страхування КАСКО.pdf', 'Уніка зелена карта.pdf']) {
      expect(detectKind({ documentType: 'other', fileName: name }).kind).toBe('policy')
    }
  })
  it('поліс, прочитаний AI як рахунок, залишається полісом', () => {
    expect(detectKind({ documentType: 'cost_invoice', fileName: 'Поліс КАСКО.pdf' }).kind).toBe('policy')
    expect(detectKind({ documentType: 'cost_invoice', fileName: 'Рахунок 12-2026.pdf' }).kind).toBe('cost_invoice')
  })
  it('документи працівника і охорона праці', () => {
    expect(detectKind({ documentType: 'other', fileName: 'Медогляд Петренко.pdf' }).kind).toBe('bhp')
    expect(detectKind({ documentType: 'other', fileName: 'Лікарняний березень.pdf' }).kind).toBe('employee')
    expect(detectKind({ documentType: 'contract', fileName: 'Трудовий договір Іваненко.pdf' }).kind).toBe('employee')
  })
  it('пропозиція, тендер, лист від держоргану, договір, акт', () => {
    expect(detectKind({ documentType: 'other', fileName: 'Комерційна пропозиція.pdf' }).kind).toBe('offer')
    expect(detectKind({ documentType: 'other', fileName: 'Тендер Prozorro дороги.pdf' }).kind).toBe('tender')
    expect(detectKind({ documentType: 'other', fileName: 'Рішення ДПС.pdf' }).kind).toBe('official')
    expect(detectKind({ documentType: 'other', fileName: 'Додаткова угода 2.pdf' }).kind).toBe('contract')
    expect(detectKind({ documentType: 'other', fileName: 'Акт виконаних робіт листопад.pdf' }).kind).toBe('protocol')
  })
  it('невідомий файл: тема листа допомагає', () => {
    expect(detectKind({ documentType: 'other', fileName: 'scan001.pdf' })).toEqual({ kind: 'other', confident: false })
    expect(detectKind({ documentType: 'other', fileName: 'scan001.pdf', texts: ['Поліс на авто'] }).kind).toBe('policy')
  })
})

describe('kolejność akcji', () => {
  it('polisa: najpierw „Dodaj do polisy”', () => {
    const r = rankActions([{ kind: 'policy', confident: true }], availableActions(all))
    expect(r.top[0]).toBe('policy')
    expect(r.rest).not.toContain('policy')
  })
  it('protokół: protokół, faktura, podpis', () => {
    expect(rankActions([{ kind: 'protocol', confident: true }], availableActions(all)).top).toEqual([
      'protocol',
      'invoice',
      'sign',
    ])
  })
  it('nierozpoznany: bez propozycji, pełna lista', () => {
    const r = rankActions([{ kind: 'other', confident: false }], availableActions(all))
    expect(r.top).toEqual([])
    expect(r.rest.length).toBe(availableActions(all).length)
  })
  it('bez Kadr i polis – tych akcji nie ma', () => {
    const a = availableActions({ ...all, canHr: false, canPolicies: false, inMail: false })
    expect(a).not.toContain('worker')
    expect(a).not.toContain('policy')
    expect(a).not.toContain('mail')
  })
})

describe('dopasowanie celu', () => {
  it('страховик, номер поліса, особа, проєкт', () => {
    expect(insurerIn('Уніка поліс ОСЦПВ')).toBe('уніка')
    expect(insurerIn('ARX КАСКО')).toBe('arx')
    expect(numberIn('Поліс № 2190-12 345', '219012345')).toBe(true)
    expect(personIn('Медогляд_Петренко_Іван.pdf', 'Іван', 'Петренко')).toBe(true)
    expect(personIn('Медогляд_Петренка Іван.pdf', 'Іван', 'Петренко')).toBe(false)
    expect(projectIn('Re: Рахунок – ЖК Зелений етап 2', 'ЖК Зелений')).toBe(true)
  })
})

describe('MiSKA: polecenia dla załączników maila', () => {
  it('розпізнає дію і вкладення', () => {
    expect(mailCommandFor(n('Що мені зробити з цими вкладеннями?'))).toEqual({ action: 'analyze', which: 'all' })
    expect(mailCommandFor(n('Додай вкладення до поліса'))).toEqual({ action: 'policy', which: 'all' })
    expect(mailCommandFor(n('Друге вкладення до картки працівника'))).toEqual({ action: 'worker', which: [2] })
    expect(mailCommandFor(n('Збережи вкладення'))).toEqual({ action: 'save', which: 'all' })
    expect(mailCommandFor(n('Передай вкладення колезі'))?.action).toBe('coworker')
  })
  it('без слова про вкладення – це не команда', () => {
    expect(mailCommandFor(n('Додай витрату 450 грн до проєкту ремонт'))).toBeNull()
  })
})
