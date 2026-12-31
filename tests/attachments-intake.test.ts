import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@vercel/blob', () => ({ put: vi.fn() }))
vi.mock('ai', () => ({ generateText: vi.fn() }))

import { normalizeText, type WaContext } from '@/lib/whatsapp/router'
import { documentAction, mediaErrorLine, otherFileType } from '@/lib/whatsapp/actions/document'
import { documentTypeFor } from '@/lib/documents/ingest'
import { fileSha256 } from '@/lib/documents/file-hash'
import { getFileExtension } from '@/lib/whatsapp/incoming'
import { MAX_MEDIA_BYTES } from '@/lib/whatsapp/meta'

const ctx = (text: string, extra: Partial<WaContext> = {}): WaContext => ({
  text,
  normalized: normalizeText(text),
  media: [],
  phone: '+48600123456',
  messageId: null,
  user: { id: 'u1', name: 'Jan', email: 'j@x.pl' },
  company: { id: 'c1', name: 'Firma', nip: null },
  role: 'company_owner',
  permissions: ['documents'],
  companies: [{ id: 'c1', name: 'Firma' }],
  ...extra,
})

describe('BUG-005: przyjmowanie załączników', () => {
  it('„wystaw fakturę” przy zdjęciu to sprzedaż, nie koszt', () => {
    expect(
      documentTypeFor(
        { kind: 'invoice', companyRole: 'unclear' },
        normalizeText('Wystaw faktury na podstawie załączników'),
      ),
    ).toBe('sales_invoice')
    expect(documentTypeFor({ kind: 'other', companyRole: 'unclear' }, normalizeText('Виставте рахунок за фото'))).toBe(
      'sales_invoice',
    )
    // AI widzi, że firma jest nabywcą – zostaje koszt
    expect(documentTypeFor({ kind: 'invoice', companyRole: 'buyer' }, normalizeText('wystaw'))).toBe('cost_invoice')
  })

  it('odcisk pliku: ta sama zawartość = ten sam odcisk', () => {
    const a = fileSha256(new TextEncoder().encode('faktura 1'))
    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(fileSha256(new TextEncoder().encode('faktura 1'))).toBe(a)
    expect(fileSha256(new TextEncoder().encode('faktura 2'))).not.toBe(a)
  })

  it('Excel, Word, CSV z WhatsAppa są zapisywane jako „inne”', () => {
    expect(
      otherFileType({
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        fileName: 'x',
        originalName: 'a.xlsx',
      }),
    ).toBeTruthy()
    expect(otherFileType({ contentType: 'application/octet-stream', fileName: 'x', originalName: 'Wyciag.CSV' })).toBe(
      'text/csv',
    )
    expect(
      otherFileType({ contentType: 'application/octet-stream', fileName: 'x', originalName: 'film.mov' }),
    ).toBeNull()
  })

  it('rozszerzenie zapisanego pliku z typu (także z parametrami)', () => {
    expect(getFileExtension('application/pdf')).toBe('pdf')
    expect(getFileExtension('text/csv; charset=utf-8')).toBe('csv')
    expect(getFileExtension('application/x-unknown')).toBe('bin')
  })

  it('limit pliku z WhatsAppa jak w „Dodaj dokument” (50 MB)', () => {
    expect(MAX_MEDIA_BYTES).toBe(50 * 1024 * 1024)
  })

  it('plik, który nie dotarł, daje jasny komunikat zamiast „nieobsługiwany rodzaj”', async () => {
    const r = await documentAction.handle(
      ctx('', {
        media: [
          {
            bytes: null,
            contentType: 'application/pdf',
            fileName: 'f',
            storedUrl: '',
            originalName: 'Duzy.pdf',
            error: 'too_large',
          },
        ],
      }),
    )
    expect(r?.reply).toContain('Duzy.pdf')
    expect(r?.reply).toContain('завеликий')
    expect(mediaErrorLine({ error: 'download', originalName: null })).toContain('Надішліть його ще раз')
  })
})
