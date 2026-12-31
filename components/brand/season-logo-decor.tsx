'use client'

import { type SeasonTheme } from '@/lib/season-theme'
import { useSeasonTheme } from '@/lib/season-theme-client'

/**
 * Dekoracja nad logo MiSK w motywie sezonowym (lib/season-theme.ts).
 * Rysowana w układzie logo (712×228), wychodzi trochę ponad napis; nie łapie kliknięć i nie drukuje się.
 */

const BULB_COLORS = ['#ff3b3b', '#ffd23f', '#3bd16f', '#3b9dff', '#ff6bd6', '#ff9a3b']

/** Przewód lampek: 4 łuki od lewej do prawej krawędzi logo. */
const SAGS = 4
const TOP = -34
const SAG = 34
function garland() {
  const seg = 712 / SAGS
  let d = `M0,${TOP}`
  const bulbs: { x: number; y: number; angle: number }[] = []
  for (let s = 0; s < SAGS; s++) {
    const x0 = s * seg
    const cx = x0 + seg / 2
    const x1 = x0 + seg
    const cy = TOP + SAG * 2
    d += ` Q${cx},${cy} ${x1},${TOP}`
    for (const t of [0.2, 0.5, 0.8]) {
      const x = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t ** 2 * x1
      const y = (1 - t) ** 2 * TOP + 2 * (1 - t) * t * cy + t ** 2 * TOP
      // nachylenie przewodu – żarówka wisi prostopadle
      const dx = 2 * (1 - t) * (cx - x0) + 2 * t * (x1 - cx)
      const dy = 2 * (1 - t) * (cy - TOP) + 2 * t * (TOP - cy)
      bulbs.push({ x, y, angle: ((Math.atan2(dy, dx) * 180) / Math.PI) * 0.6 })
    }
  }
  return { d, bulbs }
}
const GARLAND = garland()

function ChristmasLights() {
  return (
    <>
      <path d={GARLAND.d} fill="none" stroke="#1f5130" strokeWidth={5} strokeLinecap="round" />
      {GARLAND.bulbs.map((b, i) => {
        const color = BULB_COLORS[i % BULB_COLORS.length]
        return (
          <g key={i} transform={`translate(${b.x} ${b.y}) rotate(${b.angle})`}>
            <rect x={-7} y={-2} width={14} height={11} rx={2} fill="#3a4a3f" />
            <ellipse
              className="misk-bulb"
              cx={0}
              cy={26}
              rx={13}
              ry={19}
              fill={color}
              style={{ color, animationDelay: `${((i * 7) % 11) * 0.17}s` }}
            />
            <ellipse cx={-4} cy={18} rx={3} ry={6} fill="#fff" opacity={0.55} />
          </g>
        )
      })}
    </>
  )
}

function Egg({ x, y, fill, stripe, rot }: { x: number; y: number; fill: string; stripe: string; rot: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot})`}>
      <ellipse cx={0} cy={0} rx={22} ry={29} fill={fill} stroke="#00000022" strokeWidth={2} />
      <path d="M-21,-4 Q-10,-12 0,-4 T21,-4" fill="none" stroke={stripe} strokeWidth={5} />
      <path d="M-20,9 Q-10,1 0,9 T20,9" fill="none" stroke="#ffffff" strokeWidth={4} opacity={0.85} />
      <circle cx={-8} cy={-17} r={3} fill={stripe} />
      <circle cx={8} cy={-17} r={3} fill={stripe} />
    </g>
  )
}

function EasterDecor() {
  return (
    <>
      <Egg x={40} y={-26} fill="#ff8fb3" stripe="#7b3fe4" rot={-14} />
      <Egg x={88} y={-30} fill="#7fd3ff" stripe="#ff7a2f" rot={6} />
      <Egg x={134} y={-24} fill="#b6e07a" stripe="#e6307a" rot={18} />
      {/* kurczaczek */}
      <g className="misk-chick" transform="translate(660 -30)">
        <ellipse cx={0} cy={6} rx={34} ry={28} fill="#ffd93b" stroke="#e5b400" strokeWidth={2} />
        <circle cx={18} cy={-22} r={20} fill="#ffd93b" stroke="#e5b400" strokeWidth={2} />
        <circle cx={25} cy={-26} r={3.5} fill="#2b2b2b" />
        <path d="M36,-22 L48,-18 L36,-14 Z" fill="#ff8a1f" />
        <path d="M-12,0 Q-2,-10 8,2" fill="none" stroke="#e5b400" strokeWidth={4} strokeLinecap="round" />
        <path d="M6,-42 Q10,-52 16,-42 Q20,-52 24,-41" fill="none" stroke="#e5b400" strokeWidth={3} />
      </g>
    </>
  )
}

function Flower({ x, y, petal, center, r = 12 }: { x: number; y: number; petal: string; center: string; r?: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      {[0, 72, 144, 216, 288].map(a => (
        <ellipse key={a} cx={0} cy={-r} rx={r * 0.7} ry={r} fill={petal} transform={`rotate(${a})`} />
      ))}
      <circle r={r * 0.6} fill={center} />
    </g>
  )
}

function SpringDecor() {
  return (
    <>
      <Flower x={30} y={-22} petal="#ff9ec4" center="#ffd23f" />
      <Flower x={70} y={-34} petal="#ffffff" center="#ffb000" r={10} />
      <Flower x={106} y={-20} petal="#c7a6ff" center="#ffd23f" r={9} />
      <Flower x={640} y={-30} petal="#ffd23f" center="#ff7a2f" r={11} />
      <Flower x={684} y={-20} petal="#ff9ec4" center="#ffffff" r={9} />
    </>
  )
}

function SummerDecor() {
  return (
    <g transform="translate(670 -28)">
      <g className="misk-sun-rays">
        {Array.from({ length: 12 }, (_, i) => (
          <rect key={i} x={-3} y={-46} width={6} height={16} rx={3} fill="#ffb300" transform={`rotate(${i * 30})`} />
        ))}
      </g>
      <circle r={24} fill="#ffd23f" stroke="#ffb300" strokeWidth={3} />
      <circle cx={-8} cy={-4} r={3} fill="#7a4a00" />
      <circle cx={8} cy={-4} r={3} fill="#7a4a00" />
      <path d="M-9,7 Q0,15 9,7" fill="none" stroke="#7a4a00" strokeWidth={3} strokeLinecap="round" />
    </g>
  )
}

/** Sam rysunek dekoracji (bez sprawdzania kalendarza) – też do podglądu w panelu superadmina. */
export function SeasonLogoArt({ season }: { season: SeasonTheme }) {
  return (
    <svg
      aria-hidden
      data-sezon-logo={season}
      viewBox="0 0 712 228"
      preserveAspectRatio="xMidYMid meet"
      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible print:hidden"
    >
      {season === 'swieta' && <ChristmasLights />}
      {season === 'wielkanoc' && <EasterDecor />}
      {season === 'wiosna' && <SpringDecor />}
      {season === 'lato' && <SummerDecor />}
    </svg>
  )
}

export function SeasonLogoDecor() {
  const season = useSeasonTheme()
  return season ? <SeasonLogoArt season={season} /> : null
}
