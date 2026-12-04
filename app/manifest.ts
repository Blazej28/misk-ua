import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'MiSKA – Моя Інтерактивна Супер Бухгалтерка AI',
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
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
