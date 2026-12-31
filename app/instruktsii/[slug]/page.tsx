import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { TutorialDetail } from '@/components/public-site/tutorials-page'
import { TUTORIALS_CONTENT } from '@/lib/marketing/tutorials'
import { ogImage } from '@/lib/marketing/og-image'

/** Jedna instrukcja: ua.misk.work/instruktsii/<slug>. Treść: lib/marketing/tutorials.ts. */
const c = TUTORIALS_CONTENT

export const dynamicParams = false

export function generateStaticParams() {
  return c.tutorials.map(t => ({ slug: t.slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const t = c.tutorials.find(x => x.slug === slug)
  if (!t) return {}
  const title = `${t.title} – інструкція | ${c.brand.small} ${c.brand.big}`
  return {
    title,
    description: t.lead,
    openGraph: { title, description: t.lead, images: [ogImage()] },
    alternates: { canonical: `https://ua.misk.work/instruktsii/${t.slug}` },
  }
}

export default async function InstruktsiiaPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const t = c.tutorials.find(x => x.slug === slug)
  if (!t) notFound()
  return <TutorialDetail c={c} tut={t} />
}
