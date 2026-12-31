import { expect, test } from '@playwright/test'
import { phone, playTurn, login, tester } from './helpers'

const OUT = process.env.SHOTS
test.skip(!OUT, 'nur für Screenshots')

test('Würfelschale & Becher-Animation', async ({ browser }) => {
  const A = await phone(browser)
  await login(A.page, tester())
  await A.page.getByTestId('saal-kniffel').click()
  await A.page.getByTestId('duelmode-solo').click()
  await A.page.getByTestId('kniffel-start').click()
  for (let i = 0; i < 3; i++) await playTurn(A.page, 1)
  await A.page.getByTestId('roll').click()
  await expect(A.page.getByTestId('table')).toHaveAttribute('data-busy', '0', { timeout: 15000 })
  await A.page.waitForTimeout(300)
  await A.page.screenshot({ path: `${OUT}/tray-0.png` })
  await A.page.getByTestId('dice').getByRole('button').nth(1).click()
  await A.page.getByTestId('dice').getByRole('button').nth(3).click()
  await A.page.waitForTimeout(500)
  await A.page.screenshot({ path: `${OUT}/tray-1.png` })
  await A.page.getByTestId('roll').click()
  for (const t of [200, 300, 500, 400]) {
    await A.page.waitForTimeout(t)
    await A.page.screenshot({ path: `${OUT}/anim-${Date.now()}.png`, clip: { x: 0, y: 300, width: 390, height: 300 } })
  }
})
