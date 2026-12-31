import type { Metadata } from 'next'
import { TutorialsIndex } from '@/components/public-site/tutorials-page'
import { TUTORIALS_CONTENT } from '@/lib/marketing/tutorials'
import { ogImage } from '@/lib/marketing/og-image'

/** Інструкції за галузями: ua.misk.work/instruktsii. Treść: lib/marketing/tutorials.ts. */
const c = TUTORIALS_CONTENT
export const metadata: Metadata = {
  title: c.meta.title,
  description: c.meta.description,
  openGraph: { title: c.meta.title, description: c.meta.description, images: [ogImage()] },
  alternates: { canonical: 'https://ua.misk.work/instruktsii' },
}

export const dynamic = 'force-static'

export default function InstruktsiiPage() {
  return <TutorialsIndex c={c} />
}
