import { expect, test } from '@playwright/test'
import { phone, playTurn, register, uniq } from './helpers'

const OUT = process.env.SHOTS
test.skip(!OUT, 'nur für Screenshots')

test('Becher-Animation Einzelbilder', async ({ browser }) => {
  const A = await phone(browser)
  await register(A.page, uniq('e2eA'))
  await A.page.getByTestId('mode-solo').click()
  await playTurn(A.page, 1)
  await A.page.getByTestId('roll').click()
  await expect(A.page.getByTestId('table')).toHaveAttribute('data-busy', '0', { timeout: 15000 })
  await A.page.getByTestId('dice').getByRole('button').nth(0).click()
  await A.page.getByTestId('dice').getByRole('button').nth(2).click()
  await A.page.waitForTimeout(300)
  await A.page.getByTestId('roll').click()
  for (const t of [150, 350, 250, 250, 300, 500]) {
    await A.page.waitForTimeout(t)
    await A.page.screenshot({ path: `${OUT}/anim-${Date.now()}.png`, clip: { x: 0, y: 330, width: 390, height: 330 } })
  }
})
