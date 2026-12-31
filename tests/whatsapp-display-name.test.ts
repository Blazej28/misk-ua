import { describe, it, expect } from 'vitest'
import { whatsappDisplayFileName } from '@/lib/whatsapp/display-name'

describe('whatsappDisplayFileName', () => {
  it('daje czytelną nazwę zamiast technicznej', () => {
    expect(
      whatsappDisplayFileName({
        file_name: 'whatsapp-wamidHBgLNDg2-0-1796142203272.jpg',
        media_content_type: 'image/jpeg',
        document_type: 'sales_invoice',
        created_at: '2026-12-02T13:05:00Z',
      }),
    ).toBe('Рахунок з WhatsApp 02.12.2026 15-05.jpg')
  })
  it('bez rodzaju dokumentu: zdjęcie / nagranie', () => {
    expect(
      whatsappDisplayFileName({
        file_name: 'whatsapp-x-0-1.bin',
        media_content_type: 'audio/ogg',
        created_at: '2026-07-01T10:00:00Z',
      }),
    ).toBe('Голосовий запис з WhatsApp 01.07.2026 13-00.ogg')
  })
  it('nazwa od nadawcy ma pierwszeństwo', () => {
    expect(
      whatsappDisplayFileName({
        file_name: 'whatsapp-x-0-1.pdf',
        media_content_type: 'application/pdf',
        created_at: '2026-07-01T10:00:00Z',
        raw_payload: { media: [{ fileName: 'FV 12/2026.pdf' }] },
      }),
    ).toBe('FV 12/2026.pdf')
  })
})
