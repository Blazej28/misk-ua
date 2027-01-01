import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import { Analytics } from '@vercel/analytics/next'
import { AuthProvider } from '@/lib/auth'
import { ThemeProvider } from '@/lib/theme-provider'
import { ThemeVariantProvider } from '@/components/theme-variant-provider'
import { Toaster } from '@/components/ui/sonner'
import { LanguageProvider } from '@/components/language-provider'
import { PublicBackButton } from '@/components/pwa/back-button'
import { BackNav } from '@/components/nav/back-nav'
import { KeyboardScroll } from '@/components/nav/keyboard-scroll'
import { InstallPromptCatcher } from '@/components/pwa/install-prompt-catcher'
import { ogImage } from '@/lib/marketing/og-image'
import { DesktopModeNotice } from '@/components/pwa/desktop-mode-notice'
import { UI_SCALE_INIT_SCRIPT } from '@/lib/ui-scale'
import { MiskaSplashHost } from '@/components/brand/miska-loading-screen'
import { SeasonEffects } from '@/components/brand/season-effects'
import { SiteTraffic } from '@/components/site-traffic/site-traffic'
import './globals.css'

const inter = Inter({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-inter',
})

/** Klawiatura na telefonie zmniejsza widok (100dvh), więc okna formularzy nie chowają się pod nią. */
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  interactiveWidget: 'resizes-content',
  themeColor: '#0f766e',
}

export const metadata: Metadata = {
  title: 'MiSK – Моя Інтерактивна Супер Бухгалтерка',
  description:
    'Менше ганятися за клієнтами. Бухгалтерська програма з AI для бухгалтерських бюро та ФОП: рахунки, документи, податковий календар, ЄСВ і єдиний податок.',
  generator: 'v0.app',
  applicationName: 'MiSK',
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || 'https://ua.misk.work'),
  // Podgląd linku (Facebook, WhatsApp…) dla stron bez własnego openGraph – obrazek z hasłem
  openGraph: {
    type: 'website',
    siteName: 'MiSK – Моя Інтерактивна Супер Бухгалтерка',
    locale: 'uk_UA',
    images: [ogImage()],
  },
  // iPhone/iPad: „Do ekranu początkowego” otwiera MiSKa bez paska Safari
  appleWebApp: { capable: true, title: 'MiSK', statusBarStyle: 'default' },
  icons: {
    icon: [
      { url: '/icons/misk-a-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icons/misk-a-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: { url: '/icons/misk-a-apple-180.png', sizes: '180x180', type: 'image/png' },
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="uk" className="bg-background" suppressHydrationWarning>
      <head>
        {/* Rozmiar widoku (A-/A+ w menu konta) przed pierwszym malowaniem */}
        <script dangerouslySetInnerHTML={{ __html: UI_SCALE_INIT_SCRIPT }} />
      </head>
      <body className={`${inter.variable} font-sans antialiased`}>
        <ThemeVariantProvider>
          <AuthProvider>
            <ThemeProvider>
              <LanguageProvider>
                <DesktopModeNotice />
                {children}
                <MiskaSplashHost />
                <SeasonEffects />
                <BackNav />
                <KeyboardScroll />
                <PublicBackButton />
                <InstallPromptCatcher />
                <SiteTraffic />
                <Toaster richColors position="top-right" />
              </LanguageProvider>
            </ThemeProvider>
          </AuthProvider>
        </ThemeVariantProvider>
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
