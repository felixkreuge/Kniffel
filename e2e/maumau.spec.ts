import { expect, test } from '@playwright/test'
import { phone, register, uniq } from './helpers'

test('Mau-Mau zu dritt: eine Runde bis Mau-Mau', async ({ browser }) => {
  test.setTimeout(900_000)
  const [A, B, C] = [await phone(browser), await phone(browser), await phone(browser)]
  const n = [uniq('e2eM'), uniq('e2eN'), uniq('e2eO')]
  await register(A.page, n[0]); await register(B.page, n[1]); await register(C.page, n[2])
  await A.page.getByTestId('saal-maumau').click()
  await A.page.getByText('Mehrere Runden bis 100 Punkte').click() // → eine Runde
  for (const x of [n[1], n[2]]) {
    await A.page.getByTestId('match-search').fill(x.slice(0, 6))
    await A.page.getByTestId(`match-pick-${x}`).click()
  }
  await A.page.getByTestId('match-go').click()
  await expect(A.page.getByTestId('mm-hand')).toBeVisible()
  await expect(A.page.getByTestId('mm-hand').getByRole('button')).toHaveCount(5)
  const url = A.page.url()
  await B.page.goto(url); await C.page.goto(url)

  let moves = 0
  for (let i = 0; i < 4000 && moves < 600; i++) {
    if (await A.page.getByTestId('result-title').isVisible()) break
    let moved = false
    for (const P of [A, B, C]) {
      const t = P.page.getByTestId('table')
      if ((await t.getAttribute('data-turn').catch(() => null)) !== '1') continue
      const cards = P.page.locator('[data-playable="1"]')
      if (await P.page.getByTestId('wish-0').isVisible()) { await P.page.getByTestId('wish-0').click(); }
      else if (await cards.count()) {
        if ((await P.page.getByTestId('mm-hand').getByRole('button').count()) === 2) await P.page.getByTestId('mm-mau').click({ timeout: 3000 }).catch(() => {})
        const c = await cards.first().getAttribute('data-testid')
        await cards.first().click({ timeout: 3000 }).catch(() => {})
        if (Number(c?.split('-')[1]) % 8 === 4) await P.page.getByTestId('wish-0').click({ timeout: 3000 }).catch(() => {})
      } else if ((await t.getAttribute('data-drew')) === '1') {
        await P.page.getByTestId('mm-pass').click({ timeout: 3000 }).catch(() => {})
      } else {
        await P.page.getByTestId('mm-draw').click({ timeout: 3000 }).catch(() => {})
      }
      await expect(t).not.toHaveAttribute('data-turn', '1', { timeout: 4000 }).catch(() => {})
      moved = true; moves++
      if (process.env.SHOTS && moves === 6) await P.page.screenshot({ path: `${process.env.SHOTS}/mm1.png` })
      break
    }
    if (!moved) await A.page.waitForTimeout(250)
  }
  await expect(A.page.getByTestId('result-title')).toBeVisible({ timeout: 30_000 })
  const titles = await Promise.all([A, B, C].map((P) => P.page.getByTestId('result-title').textContent()))
  expect(titles.filter((t) => t?.includes('SIEG')).length).toBe(1)
  expect([...A.errors, ...B.errors, ...C.errors]).toEqual([])
})
