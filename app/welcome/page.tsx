import type { Metadata } from 'next'
import { VisitorChatWidget } from '@/components/visitor-chat/visitor-chat-widget'
import { LandingUa } from '@/components/public-site/landing-ua'
import s from '@/components/public-site/site.module.css'
import { siteFonts } from '@/components/public-site/fonts'
import { HomeNews } from '@/components/public-site/home-news'
import { FEATURES } from '@/lib/marketing/features'

export const metadata: Metadata = {
  title: 'MiSK – ваш бізнес-портфель | Моя Інтерактивна Супер Бухгалтерка',
  description:
    'Бухгалтерська програма онлайн з AI-асистенткою для бухгалтерських бюро, ФОП і ТОВ: документи, податковий календар ФОП, єдиний податок, ЄСВ, рахунки та зв’язок із бухгалтером.',
}

export default function Home() {
  return (
    <div className={`${s.page} ${siteFonts}`}>
      <LandingUa
        news={
          <HomeNews
            content={FEATURES}
            id="novyny"
            links={[{ href: '/funktsii', label: 'Усі новини й повний список функцій' }]}
          />
        }
      />
      <VisitorChatWidget />
    </div>
  )
}
