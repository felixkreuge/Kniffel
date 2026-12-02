import { expect, test } from '@playwright/test'
import { phone, playTurn, register, uniq } from './helpers'

const OUT = process.env.SHOTS
test.skip(!OUT, 'nur für Screenshots')

test('Screenshots', async ({ browser }) => {
  const A = await phone(browser)
  await register(A.page, uniq('e2eS'))
  await A.page.screenshot({ path: `${OUT}/1-home.png` })
  await A.page.getByTestId('mode-solo').click()
  for (let i = 0; i < 4; i++) await playTurn(A.page, 2)
  await A.page.getByTestId('roll').click()
  await expect(A.page.getByTestId('table')).toHaveAttribute('data-rollno', '1')
  await expect(A.page.getByTestId('table')).toHaveAttribute('data-busy', '0')
  await A.page.getByTestId('dice').getByRole('button').nth(1).click()
  await A.page.getByTestId('dice').getByRole('button').nth(3).click()
  await A.page.waitForTimeout(400)
  await A.page.screenshot({ path: `${OUT}/2-game.png` })
  await A.page.locator('[data-testid^="cat-"]').nth(2).click()
  await A.page.screenshot({ path: `${OUT}/3-select.png` })
  await A.page.goto('/#/locker')
  await A.page.waitForTimeout(600)
  await A.page.screenshot({ path: `${OUT}/4-cups.png` })
  await A.page.getByRole('button', { name: 'Würfel', exact: true }).click()
  await A.page.waitForTimeout(600)
  await A.page.screenshot({ path: `${OUT}/5-dice.png` })
  await A.page.goto('/#/stats')
  await expect(A.page.getByText('Glücks-Check')).toBeVisible()
  await A.page.waitForTimeout(800)
  await A.page.screenshot({ path: `${OUT}/6-stats.png`, fullPage: true })
})
