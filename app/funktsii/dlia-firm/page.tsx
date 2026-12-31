import type { Metadata } from 'next'
import { FeaturesPage } from '@/components/public-site/features-page'
import { FEATURES } from '@/lib/marketing/features'
import { ogImage } from '@/lib/marketing/og-image'

/** Strona do wysłania firmie (klientowi biura): wszystkie funkcje i moduły programu. */
const m = FEATURES.pages.client.meta
export const metadata: Metadata = {
  title: m.title,
  description: m.description,
  openGraph: { title: m.title, description: m.description, images: [ogImage()] },
}

export const dynamic = 'force-static'

export default function FunkcjeFirmyPage() {
  return <FeaturesPage c={FEATURES} view="klient" />
}
