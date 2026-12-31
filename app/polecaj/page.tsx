import type { Metadata } from 'next'
import Link from 'next/link'
import { COMPANY } from '@/lib/company/info'
import { DEFAULT_SETTINGS } from '@/lib/referral-program/core'
import { getReferralSettings } from '@/lib/referral-program/server'
import { REF_PUBLIC as P, fmtPct } from '@/lib/referral-program/texts'
import { ogImage } from '@/lib/marketing/og-image'

/**
 * Publiczna strona z pełnym opisem programu polecającego i stawki partnerskiej (bez logowania),
 * np. www.misk.work/polecaj. Link do niej jest w aplikacji przy „Twój link polecający”.
 * Stawki czytamy z ustawień programu (odświeżane co godzinę), napisy z lib/referral-program/texts.ts.
 */
export const metadata: Metadata = {
  title: P.metaTitle,
  description: P.metaDescription,
  openGraph: { title: P.metaTitle, description: P.metaDescription, images: [ogImage()] },
}

export const revalidate = 3600

export default async function ReferralRulesPage() {
  const s = await getReferralSettings().catch(() => DEFAULT_SETTINGS)
  return (
    <main className="min-h-screen bg-white text-zinc-900">
      <div className="mx-auto max-w-3xl space-y-10 px-5 py-10 sm:py-14">
        <header className="space-y-4">
          <p className="text-sm font-medium text-emerald-700">{P.brand}</p>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{P.title}</h1>
          <p className="text-lg text-zinc-600">{P.lead}</p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              href="/program-polecajacy"
              className="rounded-lg bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800"
            >
              {P.ctaLogin}
            </Link>
            <Link href="/register" className="rounded-lg border border-zinc-300 px-4 py-2 font-medium hover:bg-zinc-50">
              {P.ctaRegister}
            </Link>
          </div>
        </header>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold">{P.ratesTitle}</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { pct: s.l1Pct, text: P.level1(fmtPct(s.l1Pct)) },
              { pct: s.l2Pct, text: P.level2(fmtPct(s.l2Pct)) },
              ...(s.l3Pct > 0 ? [{ pct: s.l3Pct, text: P.level3(fmtPct(s.l3Pct)) }] : []),
            ].map((r, i) => (
              <div key={i} className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                <p className="text-3xl font-bold text-emerald-700">{fmtPct(r.pct)}</p>
                <p className="mt-1 text-sm text-zinc-700">{r.text}</p>
              </div>
            ))}
          </div>
          <p className="text-sm text-zinc-600">{P.ratesNote}</p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold">{P.howTitle}</h2>
          <ol className="list-decimal space-y-2 pl-5 text-zinc-700">
            {P.how.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ol>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold">{P.rulesTitle}</h2>
          <ul className="list-disc space-y-2 pl-5 text-zinc-700">
            {P.rules.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </section>

        <section id="partner" className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-5">
          <h2 className="text-xl font-semibold">{P.partnerTitle}</h2>
          <p className="text-zinc-700">{P.partnerLead}</p>
          <ul className="list-disc space-y-2 pl-5 text-zinc-700">
            {P.partner.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
          <p className="text-zinc-700">
            {P.partnerCta}{' '}
            <a href={COMPANY.emailHref} className="font-medium text-emerald-700 underline">
              {COMPANY.email}
            </a>
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold">{P.faqTitle}</h2>
          <dl className="space-y-3">
            {P.faq.map((f, i) => (
              <div key={i}>
                <dt className="font-medium">{f.q}</dt>
                <dd className="text-zinc-700">{f.a}</dd>
              </div>
            ))}
          </dl>
        </section>

        <footer className="border-t pt-4 text-xs text-zinc-500">{P.ratesAsOf}</footer>
      </div>
    </main>
  )
}
