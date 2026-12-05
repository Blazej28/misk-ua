import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'MiSK – Моя Інтерактивна Супер Бухгалтерка',
    // Aplikacja instaluje się z adresu wersji (https://ua.misk.work); id i zakres są względne, więc obejmują całą domenę.
    id: '/',
    short_name: 'MiSK',
    description: 'Менше ганятися за клієнтами. Особиста AI-бухгалтерка для бюро та ФОП.',
    start_url: '/',
    scope: '/',
    lang: 'uk',
    // Chrome/Edge na komputerze: okno z przyciskami Wstecz i Odśwież.
    // Gdzie minimal-ui nie działa (np. iPhone), zostaje standalone z przyciskiem w programie.
    display_override: ['minimal-ui'],
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#0f766e',
    categories: ['business', 'finance', 'productivity'],
    // Twarz MiSKI na zielonym tle (wyraźna na pasku zadań). Nowe nazwy plików, żeby zainstalowane aplikacje pobrały nowe ikony.
    icons: [
      { src: '/icons/misk-a-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/misk-a-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/misk-a-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/misk-a-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
