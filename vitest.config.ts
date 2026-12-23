import { defineConfig } from 'vitest/config'
import path from 'path'

export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, '.') } },
  test: { environment: 'node', testTimeout: 15_000, include: ['tests/**/*.test.ts'], env: { MISK_PWNED_CHECK: '0' } },
})
