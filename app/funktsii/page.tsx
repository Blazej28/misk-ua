import type { Metadata } from 'next'
import { FeaturesPage } from '@/components/public-site/features-page'
import { FEATURES } from '@/lib/marketing/features'
import { ogImageBiuro } from '@/lib/marketing/og-image'

/** Publiczna strona „Funkcje” – wybór: dla księgowych albo dla firm (bez logowania). Treść: lib/marketing/features.ts */
export const metadata: Metadata = {
  title: FEATURES.meta.title,
  description: FEATURES.meta.description,
  openGraph: { title: FEATURES.meta.title, description: FEATURES.meta.description, images: [ogImageBiuro()] },
}

export const dynamic = 'force-static'

export default function FunkcjePage() {
  return <FeaturesPage c={FEATURES} view="index" />
}
