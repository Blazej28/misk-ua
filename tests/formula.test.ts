import { describe, expect, it } from 'vitest'
import { evalFormula, formulaValue, isFormula } from '@/lib/invoicing/formula'

describe('formuły w polach kwot', () => {
  it('rozpoznaje formułę i zwykłą liczbę', () => {
    expect(isFormula('12,5')).toBe(false)
    expect(isFormula('-3.2')).toBe(false)
    expect(isFormula('1 200,50')).toBe(false)
    expect(isFormula('')).toBe(false)
    expect(isFormula('=12')).toBe(true)
    expect(isFormula('12*1,1')).toBe(true)
    expect(isFormula('(30+4)/2')).toBe(true)
    expect(isFormula('abc')).toBe(false)
  })
  it('liczy działania z kolejnością i nawiasami', () => {
    expect(evalFormula('=2+3*4')).toBe(14)
    expect(evalFormula('(2+3)*4')).toBe(20)
    expect(evalFormula('12,5*2')).toBe(25)
    expect(evalFormula('10/4')).toBe(2.5)
    expect(evalFormula('-5+2')).toBe(-3)
    expect(evalFormula('3x4')).toBe(12)
    expect(evalFormula('12÷3')).toBe(4)
  })
  it('procent jak w kalkulatorze', () => {
    expect(evalFormula('100-15%')).toBe(85)
    expect(evalFormula('200+10%')).toBe(220)
    expect(evalFormula('50*10%')).toBe(5)
  })
  it('odrzuca błędne wyrażenia', () => {
    expect(evalFormula('2+')).toBeNull()
    expect(evalFormula('(2+3')).toBeNull()
    expect(evalFormula('5/0')).toBeNull()
    expect(evalFormula('1.2.3')).toBeNull()
    expect(evalFormula('alert(1)')).toBeNull()
  })
  it('zaokrągla wynik do groszy', () => {
    expect(formulaValue('10/3')).toBe('3.33')
    expect(formulaValue('=67*1,1')).toBe('73.7')
  })
})
