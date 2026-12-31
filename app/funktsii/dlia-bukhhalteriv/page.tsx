import type { Metadata } from 'next'
import { FeaturesPage } from '@/components/public-site/features-page'
import { FEATURES } from '@/lib/marketing/features'
import { ogImageBiuro } from '@/lib/marketing/og-image'

/** Strona do wysłania księgowej / biuru rachunkowemu. */
const m = FEATURES.pages.accountant.meta
export const metadata: Metadata = {
  title: m.title,
  description: m.description,
  openGraph: { title: m.title, description: m.description, images: [ogImageBiuro()] },
}

export const revalidate = 3600

export default function FunkcjeKsiegowePage() {
  return <FeaturesPage c={FEATURES} view="ksiegowa" />
}
