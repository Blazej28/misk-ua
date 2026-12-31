'use client'

import { useEffect, useState } from 'react'
import { Download, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { qrSvg, type QrDesign } from '@/lib/narzedzia/qr-design'
import { svgToPngDataUrl } from '@/components/narzedzia/qr-sticker'

/**
 * Kody QR linków polecających (strona /p/KOD i WhatsApp /wa/KOD) do pobrania w jakości do druku:
 * PNG 2400×2400, SVG (wektor, logo w środku) i PDF (6×6 cm, np. na wizytówkę).
 * Wygląd jak na wizytówkach MiSK: granatowy wzór i MiSKa w środku (poziom korekcji H).
 */
const DESIGN: QrDesign = {
  frame: 'none',
  dots: 'square',
  corners: 'square',
  color: '#14284b',
  frameColor: '#14284b',
  logo: 'custom',
}

let logoCache: Promise<string | null> | null = null
function miskLogo(): Promise<string | null> {
  logoCache ??= fetch('/icons/misk-a-512.png')
    .then(r => (r.ok ? r.blob() : null))
    .then(
      b =>
        b &&
        new Promise<string>((res, rej) => {
          const fr = new FileReader()
          fr.onload = () => res(String(fr.result))
          fr.onerror = () => rej(new Error('logo'))
          fr.readAsDataURL(b)
        }),
    )
    .catch(() => null)
  return logoCache
}

export async function referralQrSvg(url: string): Promise<string> {
  const QR = (await import('qrcode')).default
  const q = QR.create(url, { errorCorrectionLevel: 'H' })
  const m = { size: q.modules.size, get: (r: number, c: number) => !!q.modules.get(r, c) }
  return qrSvg(m, DESIGN, { logoHref: await miskLogo() })
}

function save(href: string, name: string) {
  const a = document.createElement('a')
  a.href = href
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
}

async function download(url: string, base: string, kind: 'png' | 'svg' | 'pdf') {
  const svg = await referralQrSvg(url)
  if (kind === 'svg') {
    const blobUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    save(blobUrl, `${base}.svg`)
    setTimeout(() => URL.revokeObjectURL(blobUrl), 5000)
    return
  }
  const png = await svgToPngDataUrl(svg, 2400)
  if (kind === 'png') return save(png, `${base}.png`)
  const { PDFDocument } = await import('pdf-lib')
  const pdf = await PDFDocument.create()
  pdf.setTitle(`Kod QR – ${url}`)
  const side = (60 / 25.4) * 72 // 6 cm
  const page = pdf.addPage([side, side])
  const img = await pdf.embedPng(png)
  page.drawImage(img, { x: 0, y: 0, width: side, height: side })
  const bytes = await pdf.save()
  const blobUrl = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
  save(blobUrl, `${base}.pdf`)
  setTimeout(() => URL.revokeObjectURL(blobUrl), 5000)
}

function QrCard({ title, hint, url, base }: { title: string; hint: string; url: string; base: string }) {
  const [svg, setSvg] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    referralQrSvg(url)
      .then(s => alive && setSvg(s.replace(/ width="[\d.]+" height="[\d.]+">/, ' width="100%" height="100%">')))
      .catch(() => alive && setSvg(null))
    return () => {
      alive = false
    }
  }, [url])
  return (
    <div className="space-y-2 rounded-md border p-3">
      <p className="text-sm font-medium">{title}</p>
      <p className="text-xs text-muted-foreground">{hint}</p>
      <div className="mx-auto aspect-square w-40">
        {svg ? (
          <div className="h-full w-full" role="img" aria-label={title} dangerouslySetInnerHTML={{ __html: svg }} />
        ) : (
          <div className="h-full w-full animate-pulse rounded-lg bg-muted" />
        )}
      </div>
      <p className="break-all text-center text-xs text-muted-foreground">{url}</p>
      <div className="flex flex-wrap justify-center gap-2">
        {(['png', 'svg', 'pdf'] as const).map(k => (
          <Button
            key={k}
            size="sm"
            variant="outline"
            disabled={!!busy}
            onClick={async () => {
              setBusy(k)
              await download(url, base, k).catch(() => undefined)
              setBusy(null)
            }}
          >
            {busy === k ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Download className="mr-1 h-4 w-4" />}
            {k.toUpperCase()}
          </Button>
        ))}
      </div>
    </div>
  )
}

export function ReferralQrCodes({ code, link, waLink }: { code: string; link: string; waLink: string | null }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Kody QR do pobrania</p>
      <p className="text-xs text-muted-foreground">
        Na wizytówkę, ulotkę, swoją stronę albo do wysłania. PNG w wysokiej jakości (2400×2400), SVG (wektor, do
        drukarni) i PDF (6×6 cm). Kto zeskanuje kod, trafia na Twój link polecający.
      </p>
      <div className={'grid gap-3 ' + (waLink ? 'sm:grid-cols-2' : '')}>
        <QrCard
          title="Kod QR strony (rejestracja)"
          hint="Otwiera stronę powitalną z Twoim imieniem i rejestracją."
          url={link}
          base={`qr-strona-${code}`}
        />
        {waLink && (
          <QrCard
            title="Kod QR WhatsApp (MiSKa)"
            hint="Otwiera WhatsApp z MiSKą i Twoim kodem – MiSKa poprowadzi przez rejestrację."
            url={waLink}
            base={`qr-whatsapp-${code}`}
          />
        )}
      </div>
    </div>
  )
}
