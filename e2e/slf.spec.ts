import { expect, test } from '@playwright/test'
import { phone, register, uniq } from './helpers'

test('Stadt-Land-Fluss: 3 Runden zu zweit mit Stopp und Abstimmung', async ({ browser }) => {
  test.setTimeout(400_000)
  const A = await phone(browser); const B = await phone(browser)
  const nA = uniq('e2eL'); const nB = uniq('e2eK')
  await register(A.page, nA); await register(B.page, nB)
  await A.page.getByTestId('saal-slf').click()
  await A.page.getByTestId('slf-rounds-3').click() // 3 Runden
  await A.page.getByTestId('match-search').fill(nB.slice(0, 6))
  await A.page.getByTestId(`match-pick-${nB}`).click()
  await A.page.getByTestId('match-go').click()
  await expect(A.page.getByTestId('slf')).toHaveAttribute('data-phase', 'answer')
  await B.page.goto(A.page.url())
  await expect(B.page.getByTestId('slf')).toHaveAttribute('data-phase', 'answer')

  for (let r = 1; r <= 3; r++) {
    await expect(A.page.getByTestId('slf')).toHaveAttribute('data-round', String(r), { timeout: 20_000 })
    await expect(B.page.getByTestId('slf')).toHaveAttribute('data-round', String(r), { timeout: 20_000 })
    const L = (await A.page.getByTestId('slf-letter').textContent())!.trim()
    // A: eigene Antworten, B: gleiche für Kategorie 0 (→ doppelt), sonst eigene
    for (let i = 0; i < 6; i++) await A.page.getByTestId(`slf-in-${i}`).fill(`${L}anna${i}`)
    for (let i = 0; i < 6; i++) await B.page.getByTestId(`slf-in-${i}`).fill(i === 0 ? `${L.toLowerCase()}anna0` : `${L}otto${i}`)
    await A.page.waitForTimeout(1200) // Autosave
    if (process.env.SHOTS && r === 1) await A.page.screenshot({ path: `${process.env.SHOTS}/slf1.png` })
    await A.page.getByTestId('slf-stop').click()
    await expect(B.page.getByText('hat Stopp gerufen')).toBeVisible({ timeout: 10_000 })
    await B.page.getByTestId('slf-stop').click()
    await expect(A.page.getByTestId('slf')).toHaveAttribute('data-phase', 'review', { timeout: 15_000 })
    await expect(A.page.getByTestId('slf-review')).toContainText(`${L}otto3`)
    await expect(A.page.getByTestId('slf-review')).toContainText('doppelt')
    // A zweifelt eine Antwort von B an
    await A.page.locator('[data-testid^="slf-vote-Tier-"]').first().click()
    if (process.env.SHOTS && r === 1) await A.page.screenshot({ path: `${process.env.SHOTS}/slf2.png`, fullPage: true })
    await A.page.getByTestId('slf-ready').click()
    await B.page.getByTestId('slf-ready').click()
    if (r < 3) await expect(A.page.getByTestId('slf-summary')).toBeVisible({ timeout: 15_000 })
  }
  await expect(A.page.getByTestId('result-title')).toBeVisible({ timeout: 20_000 })
  // Punkte: pro Runde A = 5 (doppelt) + 4×20? Nein: B hat auch gültige → je 10; Tier von B abgelehnt → A 20
  // A: 5 + 10×4 + 20 = 65 pro Runde → 195 ; B: 5 + 10×4 + 0 = 45 → 135
  await expect(A.page.getByTestId('result-title')).toHaveText(/SIEG/)
  await expect(B.page.getByTestId('result-title')).toHaveText(/Verloren/, { timeout: 15_000 })
  await expect(A.page.locator('.font-mono.text-xl').first()).toHaveText('195')
  expect([...A.errors, ...B.errors]).toEqual([])
})
