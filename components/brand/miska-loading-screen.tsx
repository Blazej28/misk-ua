import Image from 'next/image'

/**
 * Ekran ładowania z idącą MiSKĄ (animowany WebP, cała postać). Pokazuje się zaraz po systemowym
 * ekranie startowym aplikacji (który na Androidzie umie wyświetlić tylko ikonę),
 * dopóki program wczytuje sesję i dane.
 */
export function MiskaLoadingScreen({ message = 'Ładowanie…' }: { message?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="relative flex min-h-[100dvh] flex-col items-center justify-center gap-5 overflow-hidden bg-background px-4 py-8"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/2 h-[70vh] w-[70vh] -translate-x-1/2 -translate-y-1/2 rounded-full bg-teal-300/20 blur-3xl"
      />
      <div className="relative aspect-[205/354] h-[min(48dvh,22rem)] animate-in fade-in zoom-in-95 duration-500">
        <div aria-hidden className="absolute -bottom-1 left-[12%] right-[12%] h-4 rounded-[50%] bg-black/15 blur-md" />
        <Image
          src="/images/miska-chodzi.webp"
          alt="MiSKA – Moja Interaktywna Super Księgowa"
          fill
          priority
          sizes="205px"
          unoptimized
          className="relative object-contain drop-shadow-[0_12px_28px_rgba(15,118,110,0.18)]"
        />
      </div>
      {/* Napis z logo: MiSK – Moja Interaktywna Super Księgowa */}
      <div className="relative aspect-[900/361] w-[min(70vw,16rem)]">
        <Image
          src="/images/misk-napis.webp"
          alt=""
          fill
          priority
          sizes="256px"
          className="object-contain drop-shadow-[0_6px_16px_rgba(15,118,110,0.18)]"
        />
      </div>
      <div className="relative flex items-center gap-2 text-sm text-muted-foreground">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        {message}
      </div>
    </div>
  )
}
