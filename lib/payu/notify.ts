/**
 * Automatyczne raporty PayU: gdy raport jest gotowy, PayU wysyła na „Notify url” powiadomienie XML
 * (reportNotifyRequest: reportId, reportPlanId, reportUrl, status READY). MiSK pobiera plik GET-em z reportUrl
 * z nagłówkiem „Authorization: Basic base64(posId:Drugi klucz MD5)”, bez treści żądania.
 * Funkcje bez dostępu do bazy – testowane w tests/payu.test.ts.
 */

import { unzipSync } from 'fflate'
import { decodeText, parseCsv } from '@/lib/import/text'
import type { Cell } from '@/lib/import/tabular'

export interface ReportNotify {
  reportId: string | null
  reportPlanId: string | null
  reportUrl: string | null
  status: string | null
}

function tag(xml: string, name: string): string | null {
  const m = xml.match(
    new RegExp(
      `<(?:[\\w-]+:)?${name}[^>]*>\\s*(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?\\s*</(?:[\\w-]+:)?${name}>`,
      'i',
    ),
  )
  if (!m) return null
  return (
    m[1]
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .trim() || null
  )
}

/** Odczyt powiadomienia PayU o raporcie (XML; na wszelki wypadek też JSON). */
export function parseReportNotify(body: string): ReportNotify {
  const t = body.trim()
  if (t.startsWith('{')) {
    try {
      const j = JSON.parse(t)
      const r = j.report ?? j.reportNotifyRequest?.report ?? j
      return {
        reportId: r.reportId ?? null,
        reportPlanId: r.reportPlanId ?? null,
        reportUrl: r.reportUrl ?? null,
        status: r.status ?? null,
      }
    } catch {
      return { reportId: null, reportPlanId: null, reportUrl: null, status: null }
    }
  }
  return {
    reportId: tag(t, 'reportId'),
    reportPlanId: tag(t, 'reportPlanId'),
    reportUrl: tag(t, 'reportUrl'),
    status: tag(t, 'status'),
  }
}

/** Pobieramy raport tylko z serwerów PayU (https, domena payu.*). */
export function isPayuUrl(url: string | null | undefined): boolean {
  if (!url) return false
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false
    return /(^|\.)payu\.(com|pl|cz|sk|hu|ro)$/i.test(u.hostname)
  } catch {
    return false
  }
}

export function basicAuth(posId: string, md5Key: string): string {
  return `Basic ${Buffer.from(`${posId}:${md5Key}`, 'utf8').toString('base64')}`
}

/** Plik raportu (CSV albo ZIP z CSV) → wiersze tabeli. */
export function reportRows(bytes: Uint8Array): Cell[][] {
  let data = bytes
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const files = unzipSync(bytes)
    const name = Object.keys(files).find(n => n.toLowerCase().endsWith('.csv')) ?? Object.keys(files)[0]
    if (!name) throw new Error('Archiwum z PayU jest puste')
    data = files[name]
  }
  return parseCsv(decodeText(data))
}
