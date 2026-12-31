import Image from 'next/image'
import { cn } from '@/lib/utils'
import { SeasonLogoDecor } from '@/components/brand/season-logo-decor'

/** Podpis pod napisem MiSK – w języku tej wersji aplikacji. */
export const MISK_LOGO_SUBTITLE = 'Моя Інтерактивна Супер Бухгалтерка'

type Tone = 'auto' | 'light' | 'dark'

/**
 * Logo MiSK: napis „MiSK” z łukami + podpis „— Moja Interaktywna Super Księgowa —”.
 * tone:
 *  - 'light' – na jasne tło (granatowe „Mi”),
 *  - 'dark'  – na ciemne tło (białe „Mi”, jaśniejszy turkus), np. boczne menu, panel superadmina,
 *  - 'auto'  – według motywu: jasna wersja w motywie jasnym, ciemna w ciemnym.
 * Podpis jest tekstem (ostry w każdym rozmiarze), szerokość dopasowana do napisu.
 */
export function MiskLogo({
  tone = 'auto',
  subtitle = true,
  className,
  priority,
}: {
  tone?: Tone
  subtitle?: boolean
  className?: string
  priority?: boolean
}) {
  const showLight = tone !== 'dark'
  const showDark = tone !== 'light'
  return (
    <div className={cn('flex w-48 flex-col items-stretch', className)}>
      <div className="relative aspect-[712/228] w-full">
        {showLight && (
          <Image
            src="/images/misk-logo-jasne.webp"
            alt={`MiSK – ${MISK_LOGO_SUBTITLE}`}
            fill
            sizes="(max-width: 768px) 60vw, 240px"
            priority={priority}
            className={cn('object-contain', tone === 'auto' && 'dark:hidden')}
          />
        )}
        {showDark && (
          <Image
            src="/images/misk-logo-ciemne.webp"
            alt={tone === 'auto' ? '' : `MiSK – ${MISK_LOGO_SUBTITLE}`}
            aria-hidden={tone === 'auto' ? true : undefined}
            fill
            sizes="(max-width: 768px) 60vw, 240px"
            priority={priority}
            className={cn('object-contain', tone === 'auto' && 'hidden dark:block')}
          />
        )}
        <SeasonLogoDecor />
      </div>
      {subtitle && (
        <div
          aria-hidden
          data-no-i18n
          className={cn(
            'mt-[3%] flex items-center gap-1.5 text-[9.5px] font-semibold italic leading-none tracking-tight',
            tone === 'light' && 'text-[#0b2a5b]',
            tone === 'dark' && 'text-slate-200',
            tone === 'auto' && 'text-[#0b2a5b] dark:text-slate-200',
          )}
        >
          <span className="h-[2px] flex-1 rounded-full bg-[#14a89a]" />
          <span className="whitespace-nowrap">{MISK_LOGO_SUBTITLE}</span>
          <span className="h-[2px] flex-1 rounded-full bg-[#14a89a]" />
        </div>
      )}
    </div>
  )
}
