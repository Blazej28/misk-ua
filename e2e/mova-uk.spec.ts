import { expect, test } from '@playwright/test'

// Nowa przeglądarka bez zapisanego języka (inne testy mają „pl”, playwright.config.ts)
test.use({ storageState: { cookies: [], origins: [] } })

// wersja ukraińska startuje po ukraińsku bez wybierania języka, także po odświeżeniu.
test('logowanie jest po ukraińsku w nowej przeglądarce i po odświeżeniu', async ({ page }) => {
  await page.goto('/login')
  const title = page.getByRole('heading', { name: 'З поверненням' })
  await expect(title).toBeVisible({ timeout: 15_000 })
  await page.reload()
  await expect(title).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('html')).toHaveAttribute('lang', 'uk')
})
