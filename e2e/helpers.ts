import { Browser, Page, expect } from '@playwright/test'

export const uniq = (p: string) => `${p}${Date.now().toString(36).slice(-5)}${Math.floor(Math.random() * 100)}`

export async function phone(browser: Browser, opts: { rules?: boolean } = {}) {
  const ctx = await browser.newContext({ ...(await import('@playwright/test')).devices['iPhone 13'], baseURL: 'http://localhost:4173' })
  // Regeln-Sheet öffnet sich beim ersten Spiel automatisch – in Tests standardmäßig schon „gesehen“
  if (!opts.rules) await ctx.addInitScript(() => { for (const g of ['ships', 'schocken', 'maumau', 'slf']) localStorage.setItem(`saal-rules-${g}`, '1') })
  const page = await ctx.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  return { ctx, page, errors }
}

export async function register(page: Page, name: string, pw = 'geheim1') {
  await page.goto('/#/login')
  await page.getByRole('button', { name: 'Neu hier' }).click()
  await page.getByLabel('Benutzername').fill(name)
  await page.getByLabel(/Passwort/).fill(pw)
  await page.getByRole('button', { name: 'Account erstellen' }).click()
  await expect(page.getByTestId('level-card')).toContainText(name)
}

/** Ein Zug: würfeln (1–3×, mit Halten), dann erstes freies Feld eintragen. */
export async function playTurn(page: Page, rolls: number) {
  const table = page.getByTestId('table')
  await expect(table).toHaveAttribute('data-turn', '1', { timeout: 20_000 })
  await expect(table).toHaveAttribute('data-rollno', '0')
  for (let r = 0; r < rolls; r++) {
    await expect(table).toHaveAttribute('data-busy', '0')
    await page.getByTestId('roll').click()
    await expect(table).toHaveAttribute('data-rollno', String(r + 1), { timeout: 15_000 })
    await expect(table).toHaveAttribute('data-busy', '0', { timeout: 15_000 })
    if (r === 0 && rolls > 1) await page.getByTestId('dice').getByRole('button').first().click() // ersten Würfel halten
  }
  await page.locator('[data-testid^="cat-"]').first().click()
  await page.getByTestId('confirm-score').click()
  // Zug abgeschlossen: Wurfzähler wieder 0 und nichts mehr unterwegs
  await expect(table).toHaveAttribute('data-rollno', '0', { timeout: 15_000 })
  await expect(table).toHaveAttribute('data-busy', '0', { timeout: 15_000 })
}
