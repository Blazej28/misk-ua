import type { Metadata } from 'next'
import { VisitorChatWidget } from '@/components/visitor-chat/visitor-chat-widget'
import { LandingUa } from '@/components/public-site/landing-ua'
import s from '@/components/public-site/site.module.css'
import { siteFonts } from '@/components/public-site/fonts'

export const metadata: Metadata = {
  title: 'MiSK – Моя Інтерактивна Супер Бухгалтерка | Менше ганятися за клієнтами',
  description:
    'Бухгалтерська програма онлайн з AI-асистенткою для бухгалтерських бюро, ФОП і ТОВ: документи, податковий календар ФОП, єдиний податок, ЄСВ, рахунки та зв’язок із бухгалтером.',
}

export default function Home() {
  return (
    <div className={`${s.page} ${siteFonts}`}>
      <LandingUa />
      <VisitorChatWidget />
    </div>
  )
}
