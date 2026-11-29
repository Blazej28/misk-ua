import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined }) }))

describe('załączniki zapytania ofertowego', async () => {
  const { inquiryFilesProblem, mergeInquiryFiles } = await import('@/components/invoicing/offer-inquiry-dialog')
  const file = (name: string, size = 10) => new File([new Uint8Array(size)], name)

  it('dokłada kilka plików bez duplikatów', () => {
    const a = file('przedmiar.xlsx')
    const b = file('rzut.pdf')
    const list = mergeInquiryFiles([a], [b, file('przedmiar.xlsx'), file('zdjecie.jpg')])
    expect(list.map(f => f.name)).toEqual(['przedmiar.xlsx', 'rzut.pdf', 'zdjecie.jpg'])
  })

  it('odrzuca stare formaty, zbyt wiele plików i za duże pliki', () => {
    expect(inquiryFilesProblem([file('a.xlsx'), file('b.pdf'), file('c.docx'), file('d.png')])).toBeNull()
    expect(inquiryFilesProblem([file('kosztorys.xls')])).toMatch(/\.xlsx/)
    expect(inquiryFilesProblem([file('x.zip')])).toMatch(/PDF/)
    expect(inquiryFilesProblem(Array.from({ length: 11 }, (_, i) => file(`p${i}.pdf`)))).toMatch(/10/)
    expect(inquiryFilesProblem([file('duzy.pdf', 21 * 1024 * 1024)])).toMatch(/20 MB/)
  })
})
