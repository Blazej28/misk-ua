'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ComponentProps } from 'react'
import { DOCUMENTS_UPLOAD_EVENT } from './add-actions'

export const SCAN_HREF = '/client/documents?upload=1'

/** „Skanuj”: otwiera okno dodawania dokumentu (na telefonie z aparatem), także gdy lista dokumentów jest już otwarta. */
export function ScanLink({ onClick, ...props }: Omit<ComponentProps<typeof Link>, 'href'>) {
  const pathname = usePathname()
  return (
    <Link
      {...props}
      href={SCAN_HREF}
      onClick={e => {
        onClick?.(e)
        // Ta sama strona: Next jej nie przeładuje, więc okno otwieramy zdarzeniem
        if (pathname === '/client/documents') {
          e.preventDefault()
          window.dispatchEvent(new Event(DOCUMENTS_UPLOAD_EVENT))
        }
      }}
    />
  )
}
