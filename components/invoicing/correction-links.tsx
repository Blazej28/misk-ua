'use client'

import Link from 'next/link'
import { APP_LOCALE } from '@/lib/country'
import type { CorrectedInvoiceLink, CorrectionInfo } from '@/lib/invoicing/correction-links'

const day = (d: string | null) => (d ? new Date(d + 'T12:00:00').toLocaleDateString(APP_LOCALE) : null)
const withBack = (href: string, back?: string) => (back ? `${href}?back=${encodeURIComponent(back)}` : href)

/** Karta faktury korygowanej (null = nie ma jej w MiSK). */
export function correctedInvoiceHref(o: CorrectedInvoiceLink, back?: string): string | null {
  if (o.source === 'app') return withBack(`/invoices/sales/${o.id}`, back)
  if (o.source === 'ksef') return withBack(`/ksef/${o.id}`, back)
  return null
}

/** Mały odnośnik: przy fakturze jej korekty, przy korekcie faktura, której dotyczy. */
export function CorrectionLinks({
  info,
  back,
  className = '',
}: {
  info: CorrectionInfo
  back?: string
  className?: string
}) {
  const of = info.correction_of
  const list = info.corrections ?? []
  if (!of && !list.length) return null
  const links = of
    ? [{ key: of.id || 'of', href: correctedInvoiceHref(of, back), ...of }]
    : list.map(c => ({ key: c.id, href: withBack(`/invoices/sales/${c.id}`, back), ...c }))
  return (
    <div className={`text-[11px] font-normal text-muted-foreground ${className}`} data-correction-links>
      <span>{of ? 'do faktury' : list.length > 1 ? 'korekty:' : 'korekta:'}</span>{' '}
      {links.map((l, i) => {
        const date = day(l.issue_date)
        const title = date ? `${l.number ?? ''} · ${date}` : undefined
        return (
          <span key={l.key} className="break-words">
            {i > 0 && ', '}
            {l.href ? (
              <Link
                href={l.href}
                onClick={e => e.stopPropagation()}
                onAuxClick={e => e.stopPropagation()}
                className="underline underline-offset-2 hover:text-foreground"
                title={title}
              >
                {l.number ?? '—'}
              </Link>
            ) : (
              <span title={title}>{l.number}</span>
            )}
          </span>
        )
      })}
    </div>
  )
}
