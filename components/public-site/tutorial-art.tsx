import type { ArtBubble, ArtPerson, ArtProp, ArtWho, SceneArt } from '@/lib/marketing/tutorials-types'

/**
 * Rysunek scenki samouczka z gotowych klocków (tło, osoby, rekwizyty, dymki) – wspólny dla PL, SK i UA.
 * Układ 400 × 225; tło i podłoga wychodzą poza kadr, żeby scena wypełniała każdy ekran.
 */

const W = 1600 // szerokość pasów tła wychodzących poza kadr

const SHIRT: Record<ArtWho, string> = {
  owner: '#0f4c5c',
  worker: '#f26b1d',
  worker2: '#2e7d4f',
  accountant: '#7a4e8c',
  client: '#3b6fb6',
  mechanic: '#455a64',
}
const HELMET: Partial<Record<ArtWho, string>> = { worker: '#f5c400', worker2: '#ffffff' }

function Bg({ bg }: { bg: SceneArt['bg'] }) {
  const wall = {
    office: '#eef1ef',
    shop: '#f7e9d7',
    site: '#dcebef',
    street: '#dcebef',
    workshop: '#e3e6e8',
    home: '#f3ece4',
    salon: '#f6e9ef',
  }[bg]
  const floor = {
    office: '#c9b99b',
    shop: '#d8cfc0',
    site: '#c9a77a',
    street: '#9aa3a6',
    workshop: '#9aa3a6',
    home: '#d9c7ad',
    salon: '#e3d3c6',
  }[bg]
  return (
    <g>
      <rect x={-600} y={-600} width={W} height={W} fill={wall} />
      <rect x={-600} y={172} width={W} height={700} fill={floor} />
      {bg === 'office' && (
        <g>
          <rect x={250} y={30} width={90} height={70} fill="#cfe3ea" stroke="#b9c6c9" strokeWidth={3} />
          <line x1={295} y1={30} x2={295} y2={100} stroke="#b9c6c9" strokeWidth={3} />
        </g>
      )}
      {bg === 'shop' && (
        <g>
          <rect x={-600} y={14} width={W} height={24} fill="#f26b1d" />
          <text x={20} y={31} fontFamily="Archivo, sans-serif" fontWeight={800} fontSize={13} fill="#fff">
            MARKET BUDOWLANY
          </text>
          {[0, 1, 2, 3].map(i => (
            <g key={i}>
              <rect x={20 + i * 95} y={50} width={75} height={100} fill="#e8dcc8" stroke="#cbb994" />
              <rect x={26 + i * 95} y={62} width={63} height={10} fill="#b9a27a" />
              <rect x={26 + i * 95} y={90} width={63} height={10} fill="#9fb3b8" />
              <rect x={26 + i * 95} y={118} width={63} height={10} fill="#c9a07a" />
            </g>
          ))}
        </g>
      )}
      {bg === 'site' && (
        <g>
          <line x1={330} y1={172} x2={330} y2={10} stroke="#e0a400" strokeWidth={5} />
          <line x1={250} y1={14} x2={395} y2={14} stroke="#e0a400" strokeWidth={4} />
          <line x1={270} y1={14} x2={270} y2={60} stroke="#555" strokeWidth={1.5} />
          <rect x={262} y={60} width={16} height={10} fill="#8a6a4a" />
          <rect x={20} y={70} width={150} height={102} fill="#d9d2c4" stroke="#b8ad98" />
          {[0, 1, 2].map(r =>
            [0, 1, 2, 3].map(c => (
              <rect key={`${r}${c}`} x={30 + c * 35} y={80 + r * 30} width={22} height={18} fill="#a9bcc2" />
            )),
          )}
        </g>
      )}
      {bg === 'street' && <rect x={-600} y={170} width={W} height={4} fill="#fff" opacity={0.6} />}
      {bg === 'workshop' && (
        <g>
          <rect x={230} y={30} width={150} height={142} fill="#cfd5d8" />
          {[0, 1, 2, 3, 4, 5, 6].map(i => (
            <line key={i} x1={230} y1={40 + i * 19} x2={380} y2={40 + i * 19} stroke="#b4bcc0" strokeWidth={2} />
          ))}
        </g>
      )}
      {bg === 'home' && (
        <g>
          <rect x={260} y={120} width={120} height={40} rx={10} fill="#8fa9b5" />
          <rect x={260} y={105} width={120} height={25} rx={10} fill="#a7bfca" />
        </g>
      )}
      {bg === 'salon' && (
        <g>
          <ellipse cx={320} cy={80} rx={40} ry={50} fill="#e7f1f4" stroke="#d4b8c4" strokeWidth={4} />
        </g>
      )}
    </g>
  )
}

function Person({ p }: { p: ArtPerson }) {
  const x = p.x - 30
  const shirt = SHIRT[p.who]
  const helmet = HELMET[p.who]
  return (
    <g transform={`translate(${x} 62)`}>
      <ellipse cx={30} cy={118} rx={20} ry={4} fill="#000" opacity={0.15} />
      <rect x={17} y={76} width={10} height={40} rx={4} fill="#2f3b40" />
      <rect x={33} y={76} width={10} height={40} rx={4} fill="#2f3b40" />
      <rect x={10} y={38} width={40} height={44} rx={12} fill={shirt} />
      {(p.who === 'worker' || p.who === 'worker2') && (
        <rect x={10} y={58} width={40} height={5} fill="#fff" opacity={0.55} />
      )}
      <circle cx={30} cy={26} r={13} fill="#f0c3a0" />
      {p.who === 'accountant' && <path d="M17 24a13 13 0 0126 0v-6a13 13 0 00-26 0z" fill="#4a2d22" />}
      {p.who === 'client' && <path d="M17 22a13 11 0 0126 0z" fill="#6b4a32" />}
      {p.who === 'mechanic' && <path d="M16 22a14 12 0 0128 0h6v3H16z" fill="#c62828" />}
      {helmet && (
        <g>
          <path d="M15 24a15 15 0 0130 0z" fill={helmet} />
          <rect x={13} y={22} width={34} height={4} rx={2} fill="#000" opacity={0.15} />
        </g>
      )}
      {p.phone && <rect x={41} y={18} width={7} height={14} rx={2} fill="#222" />}
      {p.talk && (
        <g fill="none" stroke="#25d366" strokeWidth={3} strokeLinecap="round">
          <path d="M54 18q8 8 0 16" />
          <path d="M62 12q14 14 0 28" />
        </g>
      )}
    </g>
  )
}

function Prop({ k }: { k: ArtProp }) {
  switch (k) {
    case 'invoices':
      return (
        <g>
          <rect x={30} y={122} width={180} height={9} rx={3} fill="#8a6a4a" />
          <rect x={40} y={131} width={8} height={41} fill="#6d533a" />
          <rect x={192} y={131} width={8} height={41} fill="#6d533a" />
          {[0, 1, 2, 3, 4, 5].map(i => (
            <rect
              key={i}
              x={70 + (i % 2) * 4}
              y={114 - i * 7}
              width={58}
              height={8}
              fill="#fff"
              stroke="#bbb"
              transform={`rotate(${i % 2 ? 3 : -4} 100 ${118 - i * 7})`}
            />
          ))}
        </g>
      )
    case 'laptop':
      return (
        <g>
          <rect x={30} y={122} width={180} height={9} rx={3} fill="#8a6a4a" />
          <rect x={40} y={131} width={8} height={41} fill="#6d533a" />
          <rect x={192} y={131} width={8} height={41} fill="#6d533a" />
          <rect x={80} y={78} width={86} height={46} rx={4} fill="#253338" />
          <rect x={85} y={83} width={76} height={36} fill="#dcebef" />
          <rect x={90} y={88} width={40} height={5} fill="#0f4c5c" />
          <rect x={90} y={98} width={60} height={4} fill="#9fb3b8" />
          <rect x={90} y={106} width={50} height={4} fill="#9fb3b8" />
        </g>
      )
    case 'car':
      return (
        <g transform="translate(20 100)">
          <ellipse cx={100} cy={86} rx={92} ry={5} fill="#000" opacity={0.15} />
          <path d="M10 60l12-30h90l30 20h44a6 6 0 016 6v14H10z" fill="#e9eef0" stroke="#9aa7ab" strokeWidth={2} />
          <path d="M30 34h40v18H24zM78 34h30l22 18H78z" fill="#9fc6d2" />
          <circle cx={45} cy={78} r={11} fill="#2b2b2b" />
          <circle cx={160} cy={78} r={11} fill="#2b2b2b" />
        </g>
      )
    case 'cart':
      return (
        <g transform="translate(100 120)">
          <rect x={0} y={8} width={80} height={40} fill="none" stroke="#666" strokeWidth={3} />
          <rect x={4} y={-10} width={12} height={54} fill="#e8e3d8" stroke="#aaa" />
          <rect x={18} y={-4} width={40} height={8} fill="#c0c7c9" />
          <rect x={40} y={14} width={20} height={14} fill="#f26b1d" />
          <circle cx={10} cy={54} r={5} fill="#333" />
          <circle cx={72} cy={54} r={5} fill="#333" />
        </g>
      )
    case 'tires':
      return (
        <g transform="translate(40 92)">
          {[0, 1, 2, 3].map(i => (
            <g key={i}>
              <ellipse cx={40} cy={70 - i * 18} rx={36} ry={10} fill="#2b2b2b" />
              <ellipse cx={40} cy={68 - i * 18} rx={14} ry={4} fill="#666" />
            </g>
          ))}
          <rect x={70} y={4} width={36} height={18} rx={3} fill="#fff" stroke="#0f4c5c" />
          <text x={76} y={17} fontSize={9} fontFamily="Inter, sans-serif" fill="#0f4c5c">
            K-118
          </text>
        </g>
      )
    case 'drill':
      return (
        <g transform="translate(90 112)">
          <rect x={0} y={10} width={60} height={22} rx={8} fill="#f5c400" />
          <rect x={60} y={17} width={30} height={6} fill="#777" />
          <rect x={14} y={32} width={18} height={30} rx={4} fill="#333" />
          <rect x={10} y={12} width={18} height={18} fill="#fff" />
          <path d="M13 15h4v4h-4zM21 15h4v4h-4zM13 23h4v4h-4zM19 21h2v2h-2zM22 24h3v3h-3z" fill="#111" />
        </g>
      )
    case 'qr':
      return (
        <g transform="translate(60 60)">
          <rect width={64} height={64} rx={6} fill="#fff" stroke="#0f4c5c" strokeWidth={2} />
          <path
            d="M8 8h18v18H8zM38 8h18v18H38zM8 38h18v18H8zM12 12h10v10H12zM42 12h10v10H42zM12 42h10v10H12zM36 36h6v6h-6zM46 38h8v6h-8zM38 48h6v8h-6zM48 48h8v8h-8z"
            fill="#111"
            fillRule="evenodd"
          />
        </g>
      )
    case 'paper':
      return (
        <g transform="translate(60 52)">
          <rect width={96} height={120} rx={5} fill="#fff" stroke="#9aa7ab" />
          <rect x={10} y={12} width={50} height={7} fill="#0f4c5c" />
          {[0, 1, 2, 3, 4].map(i => (
            <rect key={i} x={10} y={32 + i * 13} width={76 - (i % 3) * 12} height={5} fill="#cfd8da" />
          ))}
          <path d="M18 104q10-14 20 0t20 0" fill="none" stroke="#3b6fb6" strokeWidth={2} />
        </g>
      )
    case 'mail':
      return (
        <g transform="translate(70 70)">
          <rect width={90} height={60} rx={5} fill="#fff" stroke="#0f4c5c" strokeWidth={2} />
          <path d="M2 4l43 30 43-30" fill="none" stroke="#0f4c5c" strokeWidth={2} />
          <rect x={60} y={40} width={24} height={14} rx={2} fill="#f26b1d" />
          <text x={63} y={51} fontSize={8} fill="#fff" fontFamily="Inter, sans-serif">
            PDF
          </text>
        </g>
      )
    case 'calendar':
      return (
        <g transform="translate(250 34)">
          <rect width={70} height={64} rx={6} fill="#fff" stroke="#9aa7ab" />
          <rect width={70} height={16} rx={6} fill="#f26b1d" />
          {[0, 1, 2].map(r =>
            [0, 1, 2, 3].map(c => (
              <rect
                key={`${r}${c}`}
                x={7 + c * 15}
                y={23 + r * 13}
                width={11}
                height={9}
                fill={r === 1 && c === 2 ? '#0f4c5c' : '#e3e7e8'}
              />
            )),
          )}
        </g>
      )
    case 'chart':
      return (
        <g transform="translate(240 30)">
          <rect width={110} height={74} rx={6} fill="#fff" stroke="#9aa7ab" />
          {[22, 34, 30, 46, 54].map((h, i) => (
            <rect key={i} x={12 + i * 19} y={64 - h} width={12} height={h} fill={i === 4 ? '#f26b1d' : '#0f4c5c'} />
          ))}
        </g>
      )
    case 'boxes':
      return (
        <g transform="translate(40 120)">
          {[
            [0, 22],
            [34, 22],
            [17, 0],
          ].map(([x, y], i) => (
            <g key={i}>
              <rect x={x} y={y} width={32} height={30} fill="#c9a07a" stroke="#a8825c" />
              <rect x={x + 12} y={y} width={8} height={30} fill="#e2c49f" />
            </g>
          ))}
        </g>
      )
    case 'scaffold':
      return (
        <g stroke="#7d8a8f" strokeWidth={3}>
          {[180, 220].map(x => (
            <line key={x} x1={x} y1={60} x2={x} y2={172} />
          ))}
          {[80, 120, 160].map(y => (
            <line key={y} x1={176} y1={y} x2={224} y2={y} />
          ))}
        </g>
      )
    case 'chair':
      return (
        <g transform="translate(250 112)">
          <rect x={0} y={20} width={50} height={14} rx={4} fill="#3a3a3a" />
          <rect x={0} y={-14} width={14} height={38} rx={4} fill="#3a3a3a" />
          <rect x={22} y={34} width={6} height={22} fill="#888" />
        </g>
      )
    case 'bank':
      return (
        <g transform="translate(40 50)">
          <path d="M0 34L70 4l70 30z" fill="#0f4c5c" />
          {[0, 1, 2, 3].map(i => (
            <rect key={i} x={12 + i * 34} y={40} width={14} height={66} fill="#cfd8da" />
          ))}
          <rect x={0} y={106} width={140} height={10} fill="#0f4c5c" />
        </g>
      )
    case 'clock':
      return (
        <g transform="translate(200 40)">
          <circle r={20} fill="#fff" stroke="#9aa7ab" strokeWidth={3} />
          <path d="M0 0V-12M0 0H9" stroke="#14262b" strokeWidth={2.5} strokeLinecap="round" />
        </g>
      )
    case 'helmet-rack':
      return (
        <g transform="translate(36 100)">
          {[0, 1, 2].map(i => (
            <path key={i} d={`M${i * 30} 20a14 14 0 0128 0z`} fill={['#f5c400', '#fff', '#f26b1d'][i]} stroke="#999" />
          ))}
          <rect x={-4} y={20} width={96} height={4} fill="#8a6a4a" />
        </g>
      )
    case 'receipt':
      return (
        <g transform="translate(70 60)">
          <path d="M0 0h60v100l-6-4-6 4-6-4-6 4-6-4-6 4-6-4-6 4-6-4-6 4z" fill="#fff" stroke="#bbb" />
          {[0, 1, 2, 3, 4].map(i => (
            <rect key={i} x={8} y={12 + i * 12} width={44 - (i % 2) * 10} height={4} fill="#cfd8da" />
          ))}
          <rect x={8} y={78} width={44} height={6} fill="#14262b" />
        </g>
      )
  }
}

/** Zawija tekst dymka na linie po ok. `n` znaków. */
function wrap(text: string, n = 26): string[] {
  const out: string[] = []
  let line = ''
  for (const w of text.split(' ')) {
    if ((line + ' ' + w).trim().length > n && line) {
      out.push(line)
      line = w
    } else line = (line + ' ' + w).trim()
  }
  if (line) out.push(line)
  return out
}

function Bubble({ b }: { b: ArtBubble }) {
  const lines = wrap(b.text)
  const w = Math.min(190, Math.max(...lines.map(l => l.length)) * 5.7 + 22)
  const h = lines.length * 14 + 14
  const stroke = b.tone === 'accent' ? '#f26b1d' : b.tone === 'ok' ? '#25a35a' : '#0f4c5c'
  const fill = b.tone === 'accent' ? '#fff4ec' : '#ffffff'
  return (
    <g>
      <rect x={b.x} y={b.y} width={w} height={h} rx={10} fill={fill} stroke={stroke} strokeWidth={1.5} />
      <text fontFamily="Inter, system-ui, sans-serif" fontSize={10.5} fill="#14262b">
        {lines.map((l, i) => (
          <tspan key={i} x={b.x + 11} y={b.y + 18 + i * 14}>
            {l}
          </tspan>
        ))}
      </text>
    </g>
  )
}

export function TutorialArt({ art, className }: { art: SceneArt; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 400 225" style={{ overflow: 'visible' }} aria-hidden="true">
      <Bg bg={art.bg} />
      {art.props?.map(k => (
        <Prop key={k} k={k} />
      ))}
      {art.people?.map((p, i) => (
        <Person key={i} p={p} />
      ))}
      {art.bubbles?.map((b, i) => (
        <Bubble key={i} b={b} />
      ))}
      {art.caption && (
        <g>
          <rect x={14} y={186} width={art.caption.length * 8 + 24} height={28} rx={14} fill="#0f4c5c" />
          <text x={26} y={205} fontFamily="Archivo, sans-serif" fontWeight={700} fontSize={14} fill="#fff">
            {art.caption}
          </text>
        </g>
      )}
    </svg>
  )
}
