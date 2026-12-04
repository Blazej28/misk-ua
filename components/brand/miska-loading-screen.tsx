import Image from 'next/image'

/**
 * Ekran ładowania z idącą MiSKĄ (animowany WebP, cała postać). Pokazuje się zaraz po systemowym
 * ekranie startowym aplikacji (który na Androidzie umie wyświetlić tylko ikonę),
 * dopóki program wczytuje sesję i dane.
 *
 * Układ: MiSKA idzie na środku, a logo MiSK unosi się przed nią w prawym górnym rogu,
 * bez białego tła (zlewa się z tłem ekranu). Od postaci do logo prowadzi przerywana ścieżka, po której płyną
 * świetliste kropki – MiSKA zmierza do celu (dążenie do czegoś więcej).
 * Scena ma stałe proporcje 3:4, więc ścieżka SVG zawsze trafia od postaci do chmurki.
 */

// Ścieżka w układzie viewBox 0 0 300 400: od przodu postaci (na wysokości twarzy) łukiem do chmurki z logo.
const PATH = 'M 194 152 C 244 148, 276 118, 252 80'

export function MiskaLoadingScreen({ message = 'Ładowanie…' }: { message?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="relative flex min-h-[100dvh] flex-col items-center justify-center gap-3 overflow-hidden bg-background px-4 py-6"
    >
      <style>{`
        @keyframes miska-cel-unosi { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-6px) } }
        @keyframes miska-cel-poswiata { 0%,100% { opacity: .55; transform: scale(.94) } 50% { opacity: 1; transform: scale(1.06) } }
        @keyframes miska-sciezka { to { stroke-dashoffset: -24 } }
        @keyframes miska-iskra { 0%,100% { opacity: 0; transform: scale(.4) } 50% { opacity: 1; transform: scale(1) } }
        @keyframes miska-krok { 0%,100% { transform: translateX(0) } 50% { transform: translateX(4px) } }
        @media (prefers-reduced-motion: reduce) {
          .miska-anim, .miska-anim * { animation: none !important }
          .miska-kropki { display: none }
        }
      `}</style>

      {/* Tło: miękka turkusowa poświata, mocniejsza w stronę celu (prawy górny róg) */}
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/2 h-[70vh] w-[70vh] -translate-x-1/2 -translate-y-1/2 rounded-full bg-teal-300/20 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -right-[10vh] -top-[10vh] h-[45vh] w-[45vh] rounded-full bg-sky-200/40 blur-3xl"
      />

      {/* Scena 3:4 – postać na środku, logo-cel w prawym górnym rogu */}
      <div className="miska-anim relative aspect-[3/4] w-[min(94vw,calc(min(80dvh,40rem)*0.75))] animate-in fade-in duration-500">
        {/* Ścieżka od MiSKI do logo */}
        <svg aria-hidden viewBox="0 0 300 400" className="pointer-events-none absolute inset-0 h-full w-full">
          <defs>
            <linearGradient id="miska-sciezka-kolor" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="rgb(13 148 136)" stopOpacity="0.15" />
              <stop offset="100%" stopColor="rgb(13 148 136)" stopOpacity="0.55" />
            </linearGradient>
          </defs>
          <path
            d={PATH}
            fill="none"
            stroke="url(#miska-sciezka-kolor)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray="2 10"
            style={{ animation: 'miska-sciezka 1.2s linear infinite' }}
          />
          <g className="miska-kropki">
            {[0, 0.8, 1.6].map((delay) => (
              <circle key={delay} r="2.6" fill="rgb(20 184 166)" opacity="0">
                <animateMotion dur="2.4s" begin={`${delay}s`} repeatCount="indefinite" path={PATH} />
                <animate
                  attributeName="opacity"
                  values="0;0.9;0.9;0"
                  keyTimes="0;0.2;0.75;1"
                  dur="2.4s"
                  begin={`${delay}s`}
                  repeatCount="indefinite"
                />
              </circle>
            ))}
          </g>
        </svg>

        {/* Chmurka z logo – cel, do którego zmierza MiSKA */}
        <div
          className="absolute -right-[3%] top-[3%] w-[48%] sm:-right-[14%]"
          style={{ animation: 'miska-cel-unosi 3.2s ease-in-out infinite' }}
        >
          <div
            aria-hidden
            className="absolute -inset-[10%] rounded-[50%] bg-teal-200/40 blur-2xl"
            style={{ animation: 'miska-cel-poswiata 3.2s ease-in-out infinite' }}
          />
          <div className="relative aspect-[720/285] w-full">
            <Image
              src="/images/misk-napis-bez-tla.webp"
              alt=""
              fill
              priority
              sizes="(max-width: 640px) 45vw, 240px"
              className="object-contain drop-shadow-[0_4px_10px_rgba(15,118,110,0.18)]"
            />
          </div>
          {/* Iskierki przy celu */}
          {[
            { l: '-6%', t: '8%', d: '0s', s: 6 },
            { l: '96%', t: '-10%', d: '0.9s', s: 5 },
            { l: '88%', t: '92%', d: '1.7s', s: 4 },
          ].map((p) => (
            <span
              key={p.d}
              aria-hidden
              className="absolute rounded-full bg-teal-400 shadow-[0_0_8px_2px_rgba(45,212,191,0.6)]"
              style={{ left: p.l, top: p.t, width: p.s, height: p.s, animation: `miska-iskra 2.6s ease-in-out ${p.d} infinite` }}
            />
          ))}
        </div>

        {/* MiSKA – idzie na środku, lekko „naciera” w stronę celu */}
        <div
          className="absolute left-1/2 top-[30%] h-[58%] -translate-x-1/2"
          style={{ aspectRatio: '205 / 354' }}
        >
          <div className="relative h-full w-full" style={{ animation: 'miska-krok 1.6s ease-in-out infinite' }}>
            <div aria-hidden className="absolute -bottom-1 left-[12%] right-[12%] h-4 rounded-[50%] bg-black/15 blur-md" />
            <Image
              src="/images/miska-chodzi.webp"
              alt="MiSKA – Моя Інтерактивна Супер Бухгалтерка"
              fill
              priority
              sizes="205px"
              unoptimized
              className="relative object-contain drop-shadow-[0_12px_28px_rgba(15,118,110,0.18)]"
            />
          </div>
        </div>
      </div>

      <div className="relative flex items-center gap-2 text-sm text-muted-foreground">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        {message}
      </div>
    </div>
  )
}
