import type { Metadata } from 'next'
import { FeaturesPage } from '@/components/public-site/features-page'
import { FEATURES } from '@/lib/marketing/features'

/** Strona do wysłania księgowej / biuru rachunkowemu: oszczędność czasu, funkcje biura, wszystkie moduły. */
const m = FEATURES.pages.accountant.meta
export const metadata: Metadata = { title: m.title, description: m.description, openGraph: { title: m.title, description: m.description } }

export const dynamic = 'force-static'

export default function FunkcjeKsiegowePage() {
  return <FeaturesPage c={FEATURES} view="ksiegowa" />
}
