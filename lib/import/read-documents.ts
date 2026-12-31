/**
 * Historia faktur z innego programu jako dokumenty: ZIP z PDF-ami („Pobierz ZIP” w fakturowo.pl),
 * jeden PDF z wieloma fakturami („Pobierz PDF”) albo ZIP z XML-ami e-faktur („Pobierz XML dla KSeF”).
 * Czytamy w przeglądarce: pliki nie trafiają na serwer, wysyłamy tylko odczytane dane.
 */
import { hasTaxIdLength } from '@/lib/country/ua/ids'
import type { ImportContractor, ImportInvoice, ImportPayment, ParsedImport } from './types'
import { normalizeNip, parseAmount, parseDate } from './text'
import { round2 } from '@/lib/utils'

export const MAX_DOCUMENTS_FILE = 300 * 1024 * 1024

export const isDocumentFile = (name: string) => /\.(zip|pdf)$/i.test(name)

type Progress = (done: number, total: number) => void

interface Entry {
  name: string
  bytes: Uint8Array
}

/** Faktura z XML e-faktury (FA(2)/FA(3)) w formacie importu, z płatnością, jeśli jest w XML. */
export async function invoiceFromFaXml(
  xml: string,
  ksefNumber: string | null,
): Promise<{ invoice: ImportInvoice | null; seller_nip: string | null; skip?: string }> {
  const { parseFaXml } = await import('@/lib/ksef/fa-xml')
  const fa = parseFaXml(xml)
  const seller_nip = normalizeNip(fa.seller.nip)
  if (!fa.number || !fa.issueDate)
    return { invoice: null, seller_nip, skip: 'Nie rozpoznano numeru lub daty faktury w XML' }
  const net = round2(fa.vatRows.reduce((s, r) => s + r.net, 0))
  const vat = round2(fa.vatRows.reduce((s, r) => s + r.vat, 0))
  const gross = fa.totalGross ?? round2(net + vat)
  const kind = (fa.kind ?? 'VAT').replace(/^KOR_.*/, 'KOR')
  let payment: ImportPayment | null = null
  const pay = fa.payment
  if (pay) {
    const partial = (pay.partial ?? []).filter(p => p.amount)
    const paid = pay.paid ? gross : round2(partial.reduce((s, p) => s + p.amount, 0))
    const dates = [pay.paidDate, ...partial.map(p => p.date)].filter(Boolean).sort() as string[]
    const method = /przelew/i.test(pay.method ?? '')
      ? 'transfer'
      : /gotów/i.test(pay.method ?? '')
        ? 'cash'
        : /kart/i.test(pay.method ?? '')
          ? 'card'
          : null
    payment = {
      paid_amount: paid,
      payment_date: dates.pop() ?? null,
      remaining: round2(Math.max(0, gross - paid)),
      method,
      retention_amount: 0,
    }
  }
  const b = fa.buyer
  return {
    seller_nip,
    invoice: {
      invoice_type: ['VAT', 'KOR', 'ZAL', 'ROZ', 'UPR'].includes(kind) ? kind : 'VAT',
      number: fa.number,
      issue_date: parseDate(fa.issueDate)!,
      sale_date: parseDate(fa.saleDate ?? fa.salePeriod?.to ?? null),
      due_date: parseDate(pay?.dueDates?.[0] ?? null),
      counterparty_name: b.name ?? null,
      counterparty_nip: normalizeNip(b.nip) ?? b.idOther ?? null,
      counterparty_address: [b.address1, b.address2].filter(Boolean).join(', ') || null,
      net_amount: net,
      vat_amount: vat,
      gross_amount: gross,
      currency: fa.currency || 'UAH',
      corrected_number: fa.correction?.originalNumbers?.[0] ?? null,
      items:
        kind === 'KOR'
          ? []
          : fa.lines.map(l => ({
              name: l.name || 'Pozycja',
              unit: l.unit ?? null,
              quantity: parseAmount(l.qty ?? null),
              unit_price: parseAmount(l.unitNet ?? null),
              net: parseAmount(l.net ?? null),
              vat_rate: l.rate ?? null,
            })),
      ksef_number: ksefNumber,
      notes: fa.notes.join(' ').slice(0, 1000) || null,
      payment,
    },
  }
}

const ksefNumberOf = (name: string) => name.match(/(\d{10}-\d{8}-[0-9A-F]{6,}-[0-9A-F]{2})/i)?.[1] ?? null

/**
 * Odczyt plików z faktur (ZIP, PDF lub XML). companyNip: faktury innego sprzedawcy (zakupy) pomijamy.
 */
export async function readInvoiceDocuments(
  files: File[],
  companyNip: string | null,
  onProgress?: Progress,
): Promise<ParsedImport> {
  const entries: Entry[] = []
  for (const f of files) {
    if (f.size > MAX_DOCUMENTS_FILE)
      throw new Error(`Plik ${f.name} jest za duży (maks. 300 MB). Pobierz krótszy okres.`)
    const bytes = new Uint8Array(await f.arrayBuffer())
    if (/\.zip$/i.test(f.name)) {
      const { unzipSync } = await import('fflate')
      const un = unzipSync(bytes, { filter: e => /\.(pdf|xml)$/i.test(e.name) && !e.name.startsWith('__MACOSX') })
      for (const [name, data] of Object.entries(un)) entries.push({ name: name.split('/').pop()!, bytes: data })
    } else entries.push({ name: f.name, bytes })
  }
  if (!entries.length) throw new Error('W pliku nie ma faktur w PDF ani XML.')

  const company = normalizeNip(companyNip)
  const invoices: ImportInvoice[] = []
  const skipped: ParsedImport['skipped'] = []
  const programs = new Set<string>()
  const seen = new Set<string>()
  let pdfs = 0
  let xmls = 0
  const { readPdfText, PdfPasswordError } = await import('@/lib/pdf/text')
  const { parseInvoicePdf } = await import('./invoice-pdf')
  const { decodeText } = await import('./text')

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]
    onProgress?.(i, entries.length)
    try {
      const results: Array<{
        invoice: ImportInvoice | null
        seller_nip: string | null
        skip?: string
        program?: string | null
      }> = []
      if (/\.xml$/i.test(e.name)) {
        xmls++
        const text = decodeText(e.bytes)
        if (!/<Faktura[\s>]/.test(text) && !/:Faktura[\s>]/.test(text)) {
          skipped.push({ ref: e.name, reason: 'To nie jest e-faktura KSeF (FA)' })
          continue
        }
        results.push(await invoiceFromFaXml(text, ksefNumberOf(e.name)))
      } else {
        pdfs++
        const { pages } = await readPdfText(e.bytes, 3000)
        if (!pages.some(p => p.length > 10)) {
          skipped.push({ ref: e.name, reason: 'PDF bez tekstu (skan) — nie da się go odczytać' })
          continue
        }
        results.push(...parseInvoicePdf(pages))
      }
      for (const r of results) {
        if (r.program) programs.add(r.program)
        if (!r.invoice) {
          skipped.push({ ref: e.name, reason: r.skip ?? 'Nie rozpoznano faktury' })
          continue
        }
        if (company && r.seller_nip && r.seller_nip !== company) {
          skipped.push({ ref: r.invoice.number, reason: 'Sprzedawcą jest inna firma (to faktura zakupu)' })
          continue
        }
        const key = `${r.invoice.number.replace(/\s+/g, '').toUpperCase()}|${r.invoice.issue_date}`
        if (seen.has(key)) {
          skipped.push({ ref: r.invoice.number, reason: 'Ta sama faktura jest w plikach drugi raz' })
          continue
        }
        seen.add(key)
        invoices.push(r.invoice)
      }
    } catch (err) {
      skipped.push({
        ref: e.name,
        reason: err instanceof PdfPasswordError ? 'PDF chroniony hasłem' : 'Nie udało się odczytać pliku',
      })
    }
  }
  onProgress?.(entries.length, entries.length)

  // Kontrahenci z faktur (bez powtórzeń)
  const contractors = new Map<string, ImportContractor>()
  for (const inv of invoices) {
    if (!inv.counterparty_name) continue
    const key = inv.counterparty_nip ? `nip:${inv.counterparty_nip}` : `name:${inv.counterparty_name.toLowerCase()}`
    if (contractors.has(key)) continue
    const addr = inv.counterparty_address ?? ''
    const pc = addr.match(/(\d{5})\s+([^,]+)$/)
    contractors.set(key, {
      name: inv.counterparty_name,
      nip: hasTaxIdLength(inv.counterparty_nip) ? inv.counterparty_nip : null,
      tax_id: inv.counterparty_nip && !hasTaxIdLength(inv.counterparty_nip) ? inv.counterparty_nip : null,
      address: pc ? addr.slice(0, pc.index).replace(/,\s*$/, '') || null : addr || null,
      postal_code: pc?.[1] ?? null,
      city: pc?.[2]?.trim() ?? null,
      country: 'UA',
      email: null,
      phone: null,
    })
  }

  invoices.sort(
    (a, b) => b.issue_date.localeCompare(a.issue_date) || b.number.localeCompare(a.number, 'pl', { numeric: true }),
  )
  const withPay = invoices.filter(i => i.payment).length
  const warnings: string[] = []
  if (xmls && !pdfs && withPay < invoices.length / 2) {
    warnings.push(
      'XML-e e-faktur zwykle nie mają informacji o późniejszych wpłatach. Jeśli chcesz przenieść zapłaty i kaucje, wgraj eksport „Pobierz ZIP” z PDF-ami.',
    )
  }
  const what = [pdfs ? `${pdfs} PDF` : null, xmls ? `${xmls} XML` : null].filter(Boolean).join(' + ')
  return {
    format: xmls && !pdfs ? 'ksef_xml' : 'pdf',
    label: `${[...programs].join(', ') || 'Faktury'}: ${what}`,
    invoices,
    contractors: [...contractors.values()],
    products: [],
    skipped,
    warnings,
  }
}
