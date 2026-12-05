import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'MiSKA – Моя Інтерактивна Супер Бухгалтерка AI',
    // Aplikacja instaluje się z adresu wersji (https://ua.misk.work); id i zakres są względne, więc obejmują całą domenę.
    id: '/',
    short_name: 'MiSKA',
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
    // Logo MiSK (postać + napis MiSK). Nowe nazwy plików, żeby zainstalowane aplikacje pobrały nowe ikony.
    icons: [
      { src: '/icons/misk-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/misk-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/misk-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/misk-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
