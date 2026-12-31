import { describe, expect, it } from 'vitest'
import { planParts, splitInline, referencesFromHeaders, partFromAttachmentId } from '@/lib/mail/imap-structure'

describe('planParts', () => {
  it('treść HTML, PDF wysłany inline (Apple Mail) jest plikiem, obraz z cid w treści – osadzony', () => {
    const root = {
      type: 'multipart/mixed',
      childNodes: [
        {
          part: '1',
          type: 'multipart/alternative',
          childNodes: [
            { part: '1.1', type: 'text/plain' },
            { part: '1.2', type: 'text/html' },
          ],
        },
        {
          part: '2',
          type: 'application/pdf',
          disposition: 'inline',
          id: '<abc@x>',
          dispositionParameters: { filename: 'protokół 112026.pdf' },
          size: 1000,
          encoding: 'base64',
        },
        {
          part: '3',
          type: 'image/png',
          id: '<logo@x>',
          disposition: 'inline',
          parameters: { name: 'logo.png' },
          size: 100,
        },
        { part: '4', type: 'message/rfc822', childNodes: [{ part: '4.1', type: 'text/plain' }] },
        { part: '5', type: 'application/ms-tnef', parameters: { name: 'winmail.dat' } },
      ],
    }
    const plan = planParts(root)
    expect(plan.html).toBe('1.2')
    expect(plan.text).toBe('1.1')
    expect(plan.files.map(f => f.filename)).toEqual(['protokół 112026.pdf', 'lyst-3.eml', 'winmail.dat'])
    expect(plan.files[0].id).toBe('p2')
    const s = splitInline('<img src="cid:logo@x">', plan.cidImages)
    expect(s.inline.map(i => i.part)).toEqual(['3'])
    expect(splitInline('<p>bez</p>', plan.cidImages).files.length).toBe(1)
  })
  it('wiadomość jednoczęściowa = BODY[1]', () => {
    expect(planParts({ type: 'text/plain' }).text).toBe('1')
  })
  it('nagłówki References', () => {
    expect(referencesFromHeaders('References: <a@x>\r\n <b@x>\r\nIn-Reply-To: <b@x>\r\n')).toEqual(['<a@x>', '<b@x>'])
    expect(partFromAttachmentId('p1.2')).toBe('1.2')
    expect(partFromAttachmentId('0')).toBeNull()
  })
})
