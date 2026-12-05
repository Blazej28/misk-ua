import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import { Analytics } from '@vercel/analytics/next'
import { AuthProvider } from '@/lib/auth'
import { ThemeProvider } from '@/lib/theme-provider'
import { ThemeVariantProvider } from '@/components/theme-variant-provider'
import { Toaster } from '@/components/ui/sonner'
import { LanguageProvider } from '@/components/language-provider'
import { PublicBackButton } from '@/components/pwa/back-button'
import { InstallPromptCatcher } from '@/components/pwa/install-prompt-catcher'
import { DesktopModeNotice } from '@/components/pwa/desktop-mode-notice'
import { UI_SCALE_INIT_SCRIPT } from '@/lib/ui-scale'
import './globals.css'

const inter = Inter({ 
  subsets: ["latin", "latin-ext"],
  variable: '--font-inter',
});

/** Klawiatura na telefonie zmniejsza widok (100dvh), więc okna formularzy nie chowają się pod nią. */
export const viewport: Viewport = { width: 'device-width', initialScale: 1, interactiveWidget: 'resizes-content', themeColor: '#0f766e' }

export const metadata: Metadata = {
  title: 'MiSKA – Моя Інтерактивна Супер Бухгалтерка AI',
  description: 'Менше ганятися за клієнтами. Бухгалтерська програма з AI для бухгалтерських бюро та ФОП: рахунки, документи, податковий календар, ЄСВ і єдиний податок.',
  generator: 'v0.app',
  applicationName: 'MiSKA',
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || 'https://ua.misk.work'),
  // iPhone/iPad: „Do ekranu początkowego” otwiera MiSKA bez paska Safari
  appleWebApp: { capable: true, title: 'MiSKA', statusBarStyle: 'default' },
  icons: {
    icon: [
      { url: '/icons/misk-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icons/misk-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: { url: '/icons/misk-apple-180.png', sizes: '180x180', type: 'image/png' },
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
                <PublicBackButton />
                <InstallPromptCatcher />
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
