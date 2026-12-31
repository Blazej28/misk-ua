/**
 * Przewija stronę panelu na samą górę. Na telefonie w przeglądarce przewija się `main.dashboard-main`
 * (dokument stoi, żeby pasek adresu i nagłówek nie chowały się ani nie skakały – app/globals.css),
 * na komputerze i w zainstalowanej aplikacji całe okno.
 */
export function scrollPageToTop(behavior: ScrollBehavior = 'smooth') {
  if (typeof window === 'undefined') return
  const m = document.querySelector('main.dashboard-main') as HTMLElement | null
  if (m) {
    const oy = getComputedStyle(m).overflowY
    if ((oy === 'auto' || oy === 'scroll') && m.scrollTop > 0) m.scrollTo({ top: 0, behavior })
  }
  window.scrollTo({ top: 0, behavior })
}
