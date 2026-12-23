/**
 * Код QR для переказу за правилами НБУ (постанова № 97, додаток 1): znak гривні na białym kole pośrodku.
 * `src` to gotowy obraz kodu (korekcja błędów „M”, bo znak zakrywa środek kodu).
 */
export function NbuQr({ src, size, className = '' }: { src: string; size: number; className?: string }) {
  const circle = Math.round(size * 0.27)
  return (
    <span className={`relative inline-block shrink-0 ${className}`} style={{ width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="QR-код для оплати" width={size} height={size} />
      <span
        className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white font-bold leading-none text-black"
        style={{ width: circle, height: circle, fontSize: Math.round(circle * 0.72) }}
        aria-hidden
      >
        ₴
      </span>
    </span>
  )
}
