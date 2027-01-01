// Poker: Turnier gegen Bots um Coins und eine Live-Partie zu zweit
import { Page, expect, test } from '@playwright/test'
import { login, phone, tester } from './helpers'

const state = async (p: Page) => ({ phase: await p.getByTestId('poker').getAttribute('data-phase'), turn: await p.getByTestId('poker').getAttribute('data-turn'), hand: Number(await p.getByTestId('poker').getAttribute('data-hand')), nr: Number(await p.getByTestId('poker').getAttribute('data-nr')) })
/** Mitgehen oder schieben, falls ich dran bin */
async function passive(p: Page) {
  const call = p.getByTestId('poker-call'), check = p.getByTestId('poker-check')
  const b = (await check.isVisible()) ? check : (await call.isVisible()) ? call : null
  if (!b) return false
  const { nr } = await state(p)
  await b.click({ timeout: 3000 }).catch(() => {})
  await expect.poll(async () => (await state(p)).nr, { timeout: 15_000 }).not.toBe(nr)
  return true
}

test('Poker gegen Bots: Tisch aufmachen, Hand spielen, Blätter ansehen, aufgeben mit Rückblick', async ({ browser }) => {
  test.setTimeout(150_000)
  const { page, errors, ctx } = await phone(browser)
  await login(page, tester())
  await page.goto('/#/casino')
  await page.getByTestId('casino-poker').click()
  await expect(page.getByTestId('poker-rangliste')).toBeVisible()
  await page.getByTestId('poker-vs-bots').click()
  await page.getByTestId('poker-bots-2').click()
  await page.getByTestId('poker-format-tour').click()
  await page.getByTestId('poker-preset-turbo').click()
  await page.getByTestId('stake-50').click()
  await page.getByTestId('poker-more').click()
  await page.getByTestId('poker-growth-sanft').click()
  await expect(page.getByTestId('poker-levels')).toContainText('10/20')
  await expect(page.getByTestId('poker-summary')).toContainText('2 Bots (stark)')
  await page.getByTestId('poker-go').click()
  await expect(page.getByTestId('poker')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('my-cards').locator('[data-card]')).toHaveCount(2)
  await page.getByTestId('poker-ranks').click()
  await expect(page.getByTestId('poker-ranking')).toContainText('Royal Flush')
  await page.getByRole('button', { name: 'Schließen' }).last().click()
  // Zwei Hände mitspielen
  await expect.poll(async () => {
    const s = await state(page)
    if (s.phase === 'show') { const n = page.getByTestId('poker-next'); if (await n.isEnabled().catch(() => false)) await n.click({ timeout: 2000 }).catch(() => {}) } else await passive(page)
    return s.hand
  }, { timeout: 100_000, intervals: [400] }).toBeGreaterThanOrEqual(3)
  await page.getByTestId('poker-log').click()
  await expect(page.getByTestId('poker-log-sheet')).toContainText('Hand 2')
  await page.getByRole('button', { name: 'Schließen' }).last().click()
  await page.getByTestId('menu').click()
  await page.getByTestId('forfeit').click()
  await page.getByTestId('forfeit').click()
  await expect(page.getByTestId('poker-over')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('poker-recap')).toContainText('Schlechteste Karten')
  expect(errors).toEqual([])
  await ctx.close()
})

test('Poker zu zweit live: einladen, setzen, gleiches Board, fremde Karten bleiben geheim, Cash Game aufstehen', async ({ browser }) => {
  test.setTimeout(150_000)
  const a = tester(), b = tester()
  const A = await phone(browser), B = await phone(browser)
  await login(A.page, a); await login(B.page, b)
  await A.page.goto('/#/casino/poker')
  await A.page.getByTestId('poker-friends').click()
  await A.page.getByTestId('match-search').fill(b)
  await A.page.getByTestId(`match-pick-${b}`).click()
  await A.page.getByTestId('poker-format-cash').click()
  await A.page.getByTestId('stake-100').click()
  await A.page.getByTestId('poker-go').click()
  await expect(A.page.getByTestId('poker')).toBeVisible({ timeout: 20_000 })
  await B.page.goto('/#/casino/poker')
  await B.page.getByTestId('poker-tables').getByRole('button').first().click()
  await expect(B.page.getByTestId('poker')).toBeVisible({ timeout: 20_000 })
  const cards = async (p: Page) => (await p.getByTestId('my-cards').getAttribute('data-cards'))!
  await expect.poll(async () => (await cards(A.page)).split(',').length).toBe(2)
  await expect.poll(async () => (await cards(B.page)).split(',').length).toBe(2)
  expect(await cards(A.page)).not.toBe(await cards(B.page))
  await expect(A.page.getByTestId('poker-table').locator('[data-back]')).toHaveCount(2)
  await expect(A.page.getByTestId('poker-table').locator('[data-card]')).toHaveCount(0)
  // Einer erhöht, der andere geht mit
  const first = async () => ((await state(A.page)).turn === '1' ? A.page : (await state(B.page)).turn === '1' ? B.page : null)
  await expect.poll(first).not.toBeNull()
  const one = (await first())!, two = one === A.page ? B.page : A.page
  await one.getByTestId('poker-raise').click()
  await one.getByTestId('raise-Pott').click()
  await one.getByTestId('raise-go').click()
  await expect(two.getByTestId('poker-call')).toBeVisible({ timeout: 10_000 })
  await two.getByTestId('poker-call').click()
  await expect(A.page.getByTestId('poker-board')).toHaveAttribute('data-n', '3', { timeout: 10_000 })
  await expect(B.page.getByTestId('poker-board')).toHaveAttribute('data-n', '3', { timeout: 10_000 })
  const board = (p: Page) => p.getByTestId('poker-board').locator('[data-card]').evaluateAll((x) => x.map((e) => (e as HTMLElement).dataset.card).join())
  expect(await board(A.page)).toBe(await board(B.page))
  // Bis zum Showdown schieben
  await expect.poll(async () => { if ((await state(A.page)).phase === 'bet') { if (!(await passive(A.page))) await passive(B.page) } return (await state(A.page)).phase }, { timeout: 60_000, intervals: [300] }).toBe('show')
  await expect(A.page.getByTestId('poker-result')).toContainText(/gewinn|teilen/, { timeout: 10_000 })
  await expect(A.page.getByTestId('poker-table').locator('[data-card]')).toHaveCount(7)
  await A.page.getByTestId('menu').click()
  await A.page.getByTestId('forfeit').click()
  await A.page.getByTestId('forfeit').click()
  await expect(A.page.getByTestId('poker-over')).toBeVisible({ timeout: 15_000 })
  await expect(B.page.getByTestId('poker-over')).toBeVisible({ timeout: 15_000 })
  expect([...A.errors, ...B.errors]).toEqual([])
  await A.ctx.close(); await B.ctx.close()
})
