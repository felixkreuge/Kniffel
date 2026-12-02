import { expect, test } from '@playwright/test'
import { phone, register, uniq } from './helpers'
const OUT = process.env.SHOTS
test.skip(!OUT, 'nur für Screenshots')
test('Glücksrad 2.0', async ({ browser }) => {
  test.setTimeout(240_000)
  const A = await phone(browser)
  await register(A.page, uniq('e2eS'))
  await A.page.goto('/#/casino/wheel')
  await A.page.waitForTimeout(600)
  await A.page.screenshot({ path: `${OUT}/w1.png` })
  // drehen, bis das Bonusrad kommt (max 25 Versuche) – sonst normales Ergebnis
  for (let i = 0; i < 25; i++) {
    await A.page.getByTestId('spin').click()
    const bonus = await A.page.getByTestId('bonus-wheel').waitFor({ timeout: 9000 }).then(() => true).catch(() => false)
    if (bonus) { await A.page.waitForTimeout(2600); await A.page.screenshot({ path: `${OUT}/w3-bonus.png` }); break }
    await expect(A.page.getByTestId('spin')).toBeEnabled({ timeout: 30000 })
    if (i === 0) await A.page.screenshot({ path: `${OUT}/w2.png` })
  }
})
