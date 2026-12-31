import { describe, it, expect } from 'vitest'
import { execFileSync, spawnSync } from 'child_process'
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'

/**
 * Audyt 16.12.2026 (final hardening):
 * - każda akcja GitHub (`uses:`) przypięta do pełnego SHA commita z komentarzem wersji – tag można przesunąć,
 *   a joby z sekretem bazy (push na main) uruchamiają kod akcji,
 * - nowe migracje bez własnych BEGIN;/COMMIT; – transakcją zarządza automat (krok „Numery migracji”).
 */
const WF = path.resolve(__dirname, '../.github/workflows')
const SCRIPT = path.resolve(__dirname, '../.github/scripts/numery-migracji.sh')

describe('GitHub Actions przypięte do SHA', () => {
  it('każde uses: ma 40-znakowy SHA i komentarz z wersją', () => {
    const bad: string[] = []
    for (const f of readdirSync(WF).filter(f => /\.ya?ml$/.test(f))) {
      readFileSync(path.join(WF, f), 'utf8')
        .split('\n')
        .forEach((l, i) => {
          const m = l.match(/^\s*(?:-\s*)?uses:\s*(\S+)(.*)$/)
          if (!m || m[1].startsWith('./')) return
          if (!/@[0-9a-f]{40}$/.test(m[1]) || !/#\s*v\d/.test(m[2])) bad.push(`${f}:${i + 1} ${m[1]}`)
        })
    }
    expect(bad).toEqual([])
  })
})

function repoWith(files: Record<string, string>) {
  const dir = mkdtempSync(path.join(tmpdir(), 'migr-'))
  const git = (...a: string[]) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' })
  git('init', '-q')
  git('config', 'user.email', 't@t')
  git('config', 'user.name', 't')
  mkdirSync(path.join(dir, 'scripts'))
  writeFileSync(path.join(dir, 'scripts/001-start.sql'), 'select 1;\n')
  git('add', '.')
  git('commit', '-qm', 'base')
  for (const [n, c] of Object.entries(files)) writeFileSync(path.join(dir, 'scripts', n), c)
  git('add', '.')
  git('commit', '-qm', 'pr')
  return spawnSync('bash', [SCRIPT], { cwd: dir, encoding: 'utf8' })
}

describe('Numery migracji: BEGIN/COMMIT w nowych plikach', () => {
  it('BEGIN;/COMMIT; w nowej migracji albo jej ROLLBACK → błąd', () => {
    const r = repoWith({ '002-x.sql': 'BEGIN;\ncreate table t();\nCOMMIT;\n' })
    expect(r.status).toBe(1)
    expect(r.stdout).toContain('Transakcja w migracji')
    expect(repoWith({ '002-x.sql': 'select 1;\n', '002-x-ROLLBACK.sql': 'begin;\nselect 1;\ncommit;\n' }).status).toBe(
      1,
    )
  })
  it('BEGIN w treści funkcji plpgsql i END; nie są błędem; jawny wyjątek z powodem przechodzi', () => {
    const fn = 'create function f() returns void language plpgsql as $$\nBEGIN\n  perform 1;\nEND;\n$$;\n'
    expect(repoWith({ '002-x.sql': fn }).status).toBe(0)
    expect(
      repoWith({ '002-x.sql': '-- misk:transakcja-wlasna: CREATE INDEX CONCURRENTLY\nBEGIN;\nCOMMIT;\n' }).status,
    ).toBe(0)
  })
})
