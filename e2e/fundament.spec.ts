import { Page, expect, test } from '@playwright/test'
import { phone, login, tester, pickShot } from './helpers'

const closeRules = async (p: Page) => {
  const sheet = p.getByTestId('rules-sheet')
  if (await sheet.isVisible().catch(() => false)) { await p.keyboard.press('Escape'); await expect(sheet).toBeHidden() }
}

test('Fundament: Schiffe gegen Bot → Statistik → Shop-Design', async ({ browser }) => {
  test.setTimeout(400_000)
  const A = await phone(browser, { rules: true })
  const name = tester()
  await login(A.page, name)
  await expect(A.page.getByTestId('saal-ships')).toBeVisible()
  if (await A.page.getByTestId('whats-new').isVisible()) await A.page.getByTestId('whats-new-close').click()
  await expect(A.page.getByTestId('whats-new')).toBeHidden()

  await A.page.getByTestId('saal-ships').click()
  await A.page.getByTestId('saal-mode-bot').click()
  await A.page.getByTestId('match-bot-go').click()
  await expect(A.page.getByTestId('rules-sheet')).toBeVisible({ timeout: 15_000 }) // Regeln beim ersten Mal
  await closeRules(A.page)
  await A.page.getByTestId('ships-random').click()
  await A.page.getByTestId('ships-ready').click()
  await expect(A.page.getByTestId('ships-status')).toBeVisible({ timeout: 20_000 })

  test.setTimeout(600_000)
  for (let i = 0; i < 3000; i++) {
    if (await A.page.getByTestId('result-title').isVisible()) break
    if ((await A.page.getByTestId('table').getAttribute('data-turn')) !== '1') { await A.page.waitForTimeout(200); continue }
    const cell = A.page.getByTestId(`enemy-${await pickShot(A.page)}`)
    await cell.click()
    await expect(cell).toHaveAttribute('data-shot', /miss|hit|sunk/, { timeout: 10_000 })
  }
  await expect(A.page.getByTestId('result-title')).toBeVisible({ timeout: 30_000 })

  // Statistik: Saal-Tab zeigt die Partie
  await A.page.goto('/#/stats')
  await A.page.getByTestId('stats-saal').click()
  await expect(A.page.getByTestId('saal-stats')).toBeVisible()
  await A.page.getByTestId('saal-stats-ships').click()
  await expect(A.page.getByTestId('saal-history')).toContainText('Bot', { timeout: 15_000 })
  await expect(A.page.getByTestId('saal-luck')).toBeVisible()
  await A.page.getByTestId('saal-stats-maumau').click()
  await expect(A.page.getByTestId('saal-stats-empty')).toBeVisible()

  // Shop: Bierdeckel kaufen + ausrüsten
  await A.page.goto('/#/shop')
  await A.page.getByTestId('tab-saal').click()
  await expect(A.page.getByTestId('shop-saal')).toBeVisible()
  await A.page.getByTestId('item-deckel:kiez').click()
  await A.page.getByRole('button', { name: /Kaufen|kaufen/ }).last().click()
  await expect(A.page.getByTestId('item-deckel:kiez')).toContainText('AKTIV', { timeout: 10_000 })
  expect(A.errors).toEqual([])
})

test('Pass & Play: Schocken an einem Handy bis zum Ende', async ({ browser }) => {
  test.setTimeout(600_000)
  const A = await phone(browser)
  await login(A.page, tester())
  if (await A.page.getByTestId('whats-new').isVisible()) await A.page.getByTestId('whats-new-close').click()
  await A.page.getByTestId('saal-schocken').click()
  await A.page.getByTestId('saal-mode-local').click()
  await A.page.getByTestId('local-name-0').fill('Anna')
  await A.page.getByTestId('local-name-1').fill('Bert')
  await A.page.getByTestId('match-local-go').click()
  await expect(A.page.getByTestId('local-match')).toBeVisible()
  await closeRules(A.page)
  for (let i = 0; i < 3000; i++) {
    if (await A.page.getByTestId('result-title').isVisible()) break
    await closeRules(A.page)
    const roll = A.page.getByTestId('schocken-roll'); const stand = A.page.getByTestId('schocken-stand')
    if (await roll.isEnabled().catch(() => false)) { await roll.click({ timeout: 3000 }).catch(() => {}); await A.page.waitForTimeout(150) }
    else if (await stand.isEnabled().catch(() => false)) { await stand.click({ timeout: 3000 }).catch(() => {}); await A.page.waitForTimeout(150) }
    else await A.page.waitForTimeout(200)
  }
  await expect(A.page.getByTestId('result-title')).toContainText(/Anna|Bert/)
  expect(A.errors).toEqual([])
})

test('Pass & Play: Schiffe mit Übergabe-Bildschirm', async ({ browser }) => {
  const A = await phone(browser)
  await login(A.page, tester())
  if (await A.page.getByTestId('whats-new').isVisible()) await A.page.getByTestId('whats-new-close').click()
  await A.page.getByTestId('saal-ships').click()
  await A.page.getByTestId('saal-mode-local').click()
  await A.page.getByTestId('ships-mode-classic').click()
  if (process.env.SHOT) await A.page.screenshot({ path: process.env.SHOT + '-start.png' })
  await A.page.getByTestId('local-name-0').fill('Kai')
  await A.page.getByTestId('local-name-1').fill('Lea')
  await A.page.getByTestId('match-local-go').click()
  for (const who of ['Kai', 'Lea']) {
    await closeRules(A.page)
    await expect(A.page.getByTestId('handover-name')).toHaveText(who)
    await A.page.getByTestId('handover-go').click()
    await closeRules(A.page)
    await A.page.getByTestId('ships-random').click()
    await A.page.getByTestId('ships-ready').click()
  }
  // Startet Lea (Zufall), hat sie das Handy schon in der Hand – dann gibt es keine Übergabe
  await expect(A.page.getByTestId('handover-go').or(A.page.getByTestId('ships-status'))).toBeVisible()
  if (await A.page.getByTestId('handover-go').isVisible()) await A.page.getByTestId('handover-go').click()
  await expect(A.page.getByTestId('ships-status')).toBeVisible()
  await expect(A.page.getByTestId('extra-bomb')).toHaveCount(0) // klassisch
  if (process.env.SHOT) await A.page.screenshot({ path: process.env.SHOT + '-klassisch.png' })
  expect(A.errors).toEqual([])
})
