'use client'

import { Fragment, type ReactNode } from 'react'
import { useApp } from '@/lib/context'

/** Ustawienia zawsze dotyczą wybranej firmy: jej zmiana otwiera formularze od nowa (audyt 360, SEC-18). */
export default function SettingsLayout({ children }: { children: ReactNode }) {
  const { activeCompany } = useApp()
  return <Fragment key={activeCompany?.id ?? 'brak'}>{children}</Fragment>
}
