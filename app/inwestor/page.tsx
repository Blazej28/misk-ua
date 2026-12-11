import type { Metadata } from 'next'
import { InvestorPanel } from '@/components/investor/investor-panel'
import { INV_T } from '@/lib/investor/texts'

export const metadata: Metadata = { title: `${INV_T.title} · ${INV_T.slogan}` }

export default function InvestorPage() {
  return <InvestorPanel />
}
