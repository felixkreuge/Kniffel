import { expect, test } from '@playwright/test'
import { phone, register, uniq } from './helpers'

const OUT = process.env.SHOTS
test.skip(!OUT, 'nur für Screenshots')

test('Screenshots Casino 2', async ({ browser }) => {
  const A = await phone(browser)
  await register(A.page, uniq('e2eS'))
  await A.page.goto('/#/casino')
  await A.page.waitForTimeout(800)
  await A.page.screenshot({ path: `${OUT}/c1-lobby.png` })
  await A.page.goto('/#/casino/deluxe')
  await A.page.getByTestId('lines-10').click()
  await A.page.waitForTimeout(500)
  await A.page.screenshot({ path: `${OUT}/c2-lines.png` })
  // ein paar Drehs, bis ein Gewinn markiert ist
  for (let i = 0; i < 12; i++) {
    await A.page.getByTestId('spin').click()
    await A.page.waitForTimeout(2300)
    if (await A.page.getByTestId('deluxe-result').getByText('Linie').count()) break
    await expect(A.page.getByTestId('spin')).toBeEnabled({ timeout: 90000 })
  }
  await A.page.screenshot({ path: `${OUT}/c3-win.png` })
  await expect(A.page.getByTestId('spin')).toBeEnabled({ timeout: 90000 })
  await A.page.goto('/#/casino/roulette')
  await A.page.getByTestId('bet-red').click()
  await A.page.getByTestId('spin').click()
  await A.page.waitForTimeout(5000)
  await A.page.goto('/#/stats')
  await A.page.getByTestId('stats-casino').click()
  await A.page.waitForTimeout(1200)
  await A.page.screenshot({ path: `${OUT}/c4-stats.png`, fullPage: true })
})
