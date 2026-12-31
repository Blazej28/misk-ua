import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { get } from '@vercel/blob'
import type { SupabaseClient } from '@supabase/supabase-js'
import { buildTextPdf } from '@/lib/documents/text-pdf'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { csvRow, dateLabel, periodLabel, uniqueName, zipSafe } from './core'
import type { ExportRecord } from './collect'
import { buildView, type InspectionRow } from './store'
import type { SourceKey } from './core'
import { IS, IT, LOCALE, statementText } from './texts'
import { allRows } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

/**
 * Kontrola z urzędu – wzory oświadczeń (PDF) i paczka ZIP: pliki dokumentów w folderach pozycji, XML faktur
 * z KSeF i JPK, wzory oświadczeń oraz spis dokumentów (PDF i CSV). Paczka zapisuje się w prywatnym Blob
 * firmy (documents/<firma>/kontrole/…) i pobiera się ją przez /api/files – tak jak każdy dokument.
 * Plik identyczny w PL, SK i UA.
 */

type Supa = SupabaseClient
type Row = Record<string, unknown>

/** Limit paczki (rozmiar plików) – reszta zostaje w spisie z linkiem do programu. */
const MAX_BYTES = 180 * 1024 * 1024
const MAX_FILES = 2500

let fonts: { regular: Uint8Array; bold: Uint8Array } | null = null
async function pdfFonts() {
  if (fonts) return fonts
  const dir = path.join(process.cwd(), 'lib/hr/contracts/fonts')
  const [regular, bold] = await Promise.all([
    fs.readFile(path.join(dir, 'LiberationSans-Regular.ttf')),
    fs.readFile(path.join(dir, 'LiberationSans-Bold.ttf')),
  ])
  fonts = { regular, bold }
  return fonts
}

const money = (n: number | null | undefined, cur?: string | null) =>
  n == null
    ? ''
    : `${n.toLocaleString(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${cur ? ` ${cur}` : ''}`

async function companyInfo(db: Supa, companyId: string) {
  const { data } = await db.from('companies').select('*').eq('id', companyId).maybeSingle()
  const c = (data ?? {}) as Row
  const s = (k: string) => (typeof c[k] === 'string' && (c[k] as string).trim() ? (c[k] as string).trim() : null)
  const address =
    s('address') ||
    [s('street'), [s('postal_code'), s('city')].filter(Boolean).join(' ')].filter(Boolean).join(', ') ||
    null
  return { name: s('name') ?? '', taxId: s('nip') ?? s('tax_id') ?? s('dic') ?? s('ico'), address }
}

/** Wzór oświadczenia do podpisu (PDF) z danymi firmy i okresem kontroli. */
export async function statementPdf(db: Supa, row: InspectionRow, key: string, label: string): Promise<Uint8Array> {
  const c = await companyInfo(db, row.company_id)
  const today = todayInCountry()
  return buildTextPdf({
    title: label,
    meta: [],
    text: statementText(key, {
      company: c.name,
      taxId: c.taxId,
      address: c.address,
      period: periodLabel(row.period_from, row.period_to),
      authority: row.authority ?? '',
      today: dateLabel(today),
      label,
    }),
    fonts: await pdfFonts(),
    creator: IS.pdfCreator,
  })
}

async function blobBytes(fileUrlOrPath: string | null): Promise<Uint8Array | null> {
  if (!fileUrlOrPath) return null
  const p = fileUrlOrPath.startsWith('/api/files/')
    ? decodeURIComponent(fileUrlOrPath.slice('/api/files/'.length).split('?')[0])
    : fileUrlOrPath
  if (!p.startsWith('documents/')) return null
  const f = await get(p, { access: 'private' }).catch(() => null)
  if (!f || f.statusCode !== 200 || !f.stream) return null
  return new Uint8Array(await new Response(f.stream).arrayBuffer())
}

const extOf = (name: string | null, mime: string | null) => {
  const m = name?.match(/\.[A-Za-z0-9]{2,5}$/)
  if (m) return m[0].toLowerCase()
  if (mime === 'application/pdf') return '.pdf'
  if (mime?.startsWith('image/')) return `.${mime.slice(6).replace('jpeg', 'jpg')}`
  return ''
}

/** Buduje paczkę ZIP kontroli, zapisuje ją w Blob firmy i zwraca adres do pobrania. */
export async function exportInspectionZip(
  db: Supa,
  row: InspectionRow,
  allowed?: (k: SourceKey) => boolean,
  hidden?: ReadonlySet<string>,
): Promise<{ url: string; files: number; skipped: number }> {
  const { zipSync, strToU8 } = await import('fflate')
  const view = await buildView(db, row, { all: true, allowed, hidden })
  const company = await companyInfo(db, row.company_id)
  const period = periodLabel(row.period_from, row.period_to)

  // pliki dokumentów (z programu i dołączone ręcznie)
  const docIds = new Set<string>()
  for (const it of view.items) {
    if (it.status === 'na') continue
    for (const r of [...it.records, ...it.manual] as ExportRecord[]) if (r.docId) docIds.add(r.docId)
  }
  const docs = new Map<string, Row>()
  const ids = [...docIds]
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await allRows(
      db
        .from('documents')
        .select('id, file_path, file_url, original_file_name, file_name, mime_type')
        .eq('company_id', row.company_id)
        .in('id', ids.slice(i, i + 200)),
    )
    for (const d of (data ?? []) as Row[]) docs.set(String(d.id), d)
  }
  // XML faktur i JPK
  const xmlWanted: Record<string, string[]> = { sales_invoices: [], ksef_imported_invoices: [], jpk_files: [] }
  for (const it of view.items)
    if (it.status !== 'na')
      for (const r of it.records as ExportRecord[]) if (r.xml) xmlWanted[r.xml.table].push(r.xml.id)
  const xml = new Map<string, string>()
  for (const [table, list] of Object.entries(xmlWanted)) {
    const col = table === 'jpk_files' ? 'xml' : 'xml_content'
    for (let i = 0; i < list.length; i += 100) {
      const { data } = await db
        .from(table)
        .select(`id, ${col}`)
        .eq('company_id', row.company_id)
        .in('id', list.slice(i, i + 100))
      for (const d of (data ?? []) as Row[])
        if (typeof d[col] === 'string' && d[col]) xml.set(`${table}:${d.id}`, d[col] as string)
    }
  }

  const files: Record<string, [Uint8Array, { level: 0 | 6 }]> = {}
  const csv: string[] = [csvRow(IS.zipCsvHeader)]
  const index: string[] = []
  let bytes = 0
  let count = 0
  let skipped = 0
  const add = (name: string, data: Uint8Array, compress: boolean) => {
    if (bytes + data.length > MAX_BYTES || count >= MAX_FILES) {
      skipped++
      return false
    }
    files[name] = [data, { level: compress ? 6 : 0 }]
    bytes += data.length
    count++
    return true
  }
  const base = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') ?? ''

  let n = 0
  for (const it of view.items) {
    n++
    const folder = `${String(n).padStart(2, '0')} ${zipSafe(it.label, 60)}`
    const used = new Set<string>()
    const status = IT.itemStatus[it.status] ?? it.status
    index.push(`${n}. ${it.label} – ${status}${it.found ? ` (${it.found})` : ''}`)
    if (it.status === 'na') {
      csv.push(csvRow([it.label, status, '', '', '', '', '']))
      continue
    }
    if (it.statement) {
      const pdf = await statementPdf(db, row, it.key, it.label).catch(() => null)
      if (pdf) {
        const name = `${IS.zipFolderStatements}/${zipSafe(IS.statementFile(it.label), 120)}`
        add(name, pdf, false)
      }
    }
    const recs = [...(it.records as ExportRecord[]), ...(it.manual as ExportRecord[])]
    if (!recs.length) csv.push(csvRow([it.label, status, '', '', '', '', '']))
    for (const r of recs) {
      let inZip = ''
      const d = r.docId ? docs.get(r.docId) : null
      if (d) {
        const data = await blobBytes((d.file_path as string | null) || (d.file_url as string | null)).catch(() => null)
        if (data) {
          const orig = (d.original_file_name as string | null) || (d.file_name as string | null)
          const ext = extOf(orig, d.mime_type as string | null)
          // etykietą bywa nazwa pliku, więc bez „.pdf.pdf”
          const label =
            ext && r.label.toLowerCase().endsWith(ext.toLowerCase()) ? r.label.slice(0, -ext.length) : r.label
          const nm = uniqueName(`${zipSafe(label, 70)}${ext}`, used)
          if (add(`${folder}/${nm}`, data, false)) inZip = `${folder}/${nm}`
        }
      }
      const x = r.xml ? xml.get(`${r.xml.table}:${r.xml.id}`) : null
      if (x) {
        const nm = uniqueName(`${zipSafe(r.label, 70)}.xml`, used)
        if (add(`${folder}/${nm}`, strToU8(x), true)) inZip = inZip ? `${inZip}, ${folder}/${nm}` : `${folder}/${nm}`
      }
      csv.push(
        csvRow([
          it.label,
          status,
          r.label,
          r.date ? dateLabel(r.date) : '',
          money(r.amount ?? null, r.currency),
          inZip || IS.zipNoFile,
          r.href.startsWith('/') ? `${base}${r.href}` : r.href,
        ]),
      )
    }
  }
  if (skipped) index.push('', IS.zipSkipped(skipped))

  const spisPdf = await buildTextPdf({
    title: IS.zipIndexTitle(row.title),
    meta: IS.zipIndexMeta(company.name, period, row.authority ?? ''),
    text: index.join('\n'),
    fonts: await pdfFonts(),
    creator: IS.pdfCreator,
  })
  files[`${IS.zipIndexName}.pdf`] = [spisPdf, { level: 0 }]
  files[`${IS.zipIndexName}.csv`] = [strToU8(`﻿${csv.join('\r\n')}`), { level: 6 }]

  const zip = zipSync(files)
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')
  // losowa końcówka: w paczce mogą być listy płac, a adresu nie wolno zgadnąć osobie z samym podglądem dokumentów
  const saved = await putPrivateFile(
    `documents/${row.company_id}/kontrole/${row.id}/kontrola-${row.id.slice(0, 8)}-${stamp}-${randomUUID()}.zip`,
    Buffer.from(zip),
    'application/zip',
  )
  return { url: saved.url, files: count, skipped }
}
