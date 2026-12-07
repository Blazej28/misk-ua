import { describe, expect, it } from 'vitest'
import { isHelpCommand, panelHelpText } from '@/lib/si-msk/commands-core'
import { normalizeText } from '@/lib/whatsapp/router'

describe('команди MiSKA: допомога', () => {
  it('«допомога» і «що ти вмієш?»', () => {
    expect(isHelpCommand(normalizeText('допомога'))).toBe(true)
    expect(isHelpCommand(normalizeText('Що ти вмієш зробити?'))).toBe(true)
    expect(isHelpCommand(normalizeText('що можеш?'))).toBe(true)
    expect(isHelpCommand(normalizeText('pomoc'))).toBe(true)
    expect(isHelpCommand(normalizeText('допомога з ПДВ за листопад'))).toBe(false)
  })
  it('список команд без KSeF', () => {
    expect(panelHelpText()).toContain('Додати документ')
    expect(panelHelpText()).not.toContain('KSeF')
  })
})
