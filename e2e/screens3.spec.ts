import { test } from '@playwright/test'
import { phone, register, uniq } from './helpers'
const OUT = process.env.SHOTS
test.skip(!OUT, 'nur für Screenshots')
test('Screenshot Modus-Auswahl', async ({ browser }) => {
  const A = await phone(browser)
  await register(A.page, uniq('e2eS'))
  await A.page.getByTestId('challenge-btn').click()
  await A.page.getByTestId('pick-kniffel').click()
  await A.page.getByTestId('duelmode-async').click()
  await A.page.waitForTimeout(600)
  await A.page.screenshot({ path: `${OUT}/m1-picker.png` })
})
