import { NextRequest, NextResponse } from 'next/server'
import { requireUser, jsonError } from '@/lib/auth/company-access'
import fs from 'node:fs/promises'
import path from 'node:path'
import { buildTextPdf } from '@/lib/documents/text-pdf'

import { NA_SRV } from '@/lib/documents/next-actions-texts'

export const dynamic = 'force-dynamic'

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

/** Bez emoji i znaków sterujących (czcionka PDF ich nie ma). */
const clean = (s: unknown, max: number) =>
  String(s ?? '')
    .replace(/[\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F​-‏️]/g, '')
    .replace(/\t/g, '    ')
    .slice(0, max)

/**
 * POST /api/poczta/text-pdf – Poczta → zaznaczony tekst maila → „Zrób PDF”: { title, meta: string[], text } → plik PDF.
 * Zapis w Moich dokumentach robi potem przeglądarka przez /api/documents/upload (te same zasady co inne pliki).
 */
export async function POST(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const b = (await request.json().catch(() => ({}))) as { title?: string; meta?: unknown; text?: string }
  const text = clean(b.text, 60000).trim()
  if (!text) return jsonError(400, NA_SRV.selectText)
  const meta = Array.isArray(b.meta) ? b.meta.slice(0, 4).map(m => clean(m, 300)) : []
  const pdf = await buildTextPdf({
    title: clean(b.title, 200).trim() || NA_SRV.pdfTitle,
    meta,
    text,
    fonts: await pdfFonts(),
    creator: NA_SRV.pdfCreator,
  })
  return new NextResponse(Buffer.from(pdf), {
    headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store' },
  })
}
