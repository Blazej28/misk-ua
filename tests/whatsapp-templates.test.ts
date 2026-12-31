import { describe, expect, it, vi } from 'vitest'
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))
import {
  greetingName,
  isTemplateButtonReply,
  renderTemplateBody,
  templateCreatePayload,
  WA_TEMPLATES,
} from '@/lib/whatsapp/templates'
import { isOutsideWindowError } from '@/lib/whatsapp/send'

describe('szablony WhatsApp', () => {
  it('każdy szablon ma przykład dla każdej zmiennej i zmienna nie stoi na początku ani końcu', () => {
    for (const t of Object.values(WA_TEMPLATES)) {
      const vars = [...t.body.matchAll(/\{\{(\d+)\}\}/g)].map(m => Number(m[1]))
      expect(Math.max(...vars)).toBe(t.example.length)
      expect(t.body.trim().startsWith('{{')).toBe(false)
      expect(t.body.trim().endsWith('}}')).toBe(false)
      expect(t.name).toMatch(/^[a-z0-9_]+$/)
    }
  })
  it('payload do Meta: body z przykładem, stopka, przycisk szybkiej odpowiedzi', () => {
    const p = templateCreatePayload(WA_TEMPLATES.waiting)
    expect(p.language).toBe('uk')
    expect(p.category).toBe('UTILITY')
    expect(p.components[0]).toMatchObject({ type: 'BODY', example: { body_text: [WA_TEMPLATES.waiting.example] } })
    expect(p.components[2]).toMatchObject({
      type: 'BUTTONS',
      buttons: [{ type: 'QUICK_REPLY', text: WA_TEMPLATES.waiting.button }],
    })
  })
  it('wstawia wartości do treści', () => {
    expect(renderTemplateBody(WA_TEMPLATES.waiting, ['Piotr', 'Twojej księgowej'])).toContain('Piotr')
  })
  it('rozpoznaje kliknięcie przycisku', () => {
    expect(isTemplateButtonReply(WA_TEMPLATES.waiting.button!)).toBe(true)
    expect(isTemplateButtonReply(` ${WA_TEMPLATES.waiting.button!.toLowerCase()} `)).toBe(true)
    expect(isTemplateButtonReply('ile mam VAT?')).toBe(false)
  })
  it('imię do powitania', () => {
    expect(greetingName('Piotr Balczukiewicz')).toBe('Piotr')
    expect(greetingName(null)).toBe('клієнте')
  })
  it('błąd poza oknem 24 h', () => {
    expect(isOutsideWindowError('Meta 400: (#131047) Re-engagement message')).toBe(true)
    expect(isOutsideWindowError('Meta 401: Invalid OAuth access token')).toBe(false)
  })
})
