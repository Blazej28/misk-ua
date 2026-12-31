'use client'

import { Fragment } from 'react'
import Link from 'next/link'
import { parseMiskaLine } from '@/lib/si-msk/rich-text'

/** Tekst odpowiedzi MiSKi: nowe linie, **pogrubienie** i klikalne linki (np. do szkicu faktury). */
export function MiskaRichText({ text }: { text: string }) {
  return (
    <>
      {text.split('\n').map((line, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          {parseMiskaLine(line).map((p, j) =>
            p.kind === 'bold' ? (
              <strong key={j}>{p.text}</strong>
            ) : p.kind === 'link' ? (
              p.internal ? (
                <Link key={j} href={p.href} className="break-all font-medium text-primary underline underline-offset-2">
                  {p.text}
                </Link>
              ) : (
                <a
                  key={j}
                  href={p.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-all font-medium text-primary underline underline-offset-2"
                >
                  {p.text}
                </a>
              )
            ) : (
              <Fragment key={j}>{p.text}</Fragment>
            ),
          )}
        </Fragment>
      ))}
    </>
  )
}
