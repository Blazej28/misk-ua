/**
 * Build strony: najpierw „next build” bez typów, potem sprawdzenie typów w osobnym procesie.
 * „next build” sprawdzał typy, trzymając w pamięci cały Turbopack, i na Vercelu kończyło się to out_of_memory
 * (21.12.2026). Po zakończeniu „next build” jego pamięć jest wolna. Błąd typów nadal zatrzymuje wdrożenie,
 * a tsc widzi też typy tras wygenerowane w .next/types.
 *
 * tsc pracuje przyrostowo: stan leży w .next/cache, które Vercel przenosi między wdrożeniami. Sprawdza ponownie tylko
 * pliki o zmienionej treści i te, które od nich zależą; zapamiętane błędy zgłasza znowu. Bez stanu (pierwszy build,
 * „Redeploy without cache”, nowa wersja TypeScript) sprawdza wszystko od zera. Od zera trwało to 2,5 min z 3,4 min wdrożenia.
 *
 * Bez plików testów (tsconfig.wdrozenie.json): z nimi sprawdzenie od zera przekroczyło 6 GB i wdrożenie #661 padło
 * (29.12.2026). Testy nie trafiają na stronę, a ich typy sprawdza w każdym PR wymagany check „sprawdzenie”.
 */
import { spawnSync } from 'node:child_process'

function run(cmd, args, env) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env } })
  if (r.error) console.error(r.error)
  if (r.status !== 0) process.exit(r.status ?? 1)
}

run('next', ['build'], { MISK_TYPES_AFTER_BUILD: '1' })
console.log('Sprawdzam typy (tsc)…')
const typy = ['-p', 'tsconfig.wdrozenie.json', '--noEmit', '--incremental']
run('tsc', [...typy, '--tsBuildInfoFile', '.next/cache/tsc-build.tsbuildinfo'], {
  NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --max-old-space-size=6656`.trim(),
})
