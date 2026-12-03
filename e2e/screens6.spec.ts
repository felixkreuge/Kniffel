import { expect, test } from '@playwright/test'
import { phone, register, uniq } from './helpers'
const OUT = process.env.SHOTS
test.skip(!OUT, 'nur für Screenshots')
test('Schiffe Screens', async ({ browser }) => {
  test.setTimeout(200_000)
  const A = await phone(browser); const B = await phone(browser)
  const nB = uniq('e2eT')
  await register(A.page, uniq('e2eS')); await register(B.page, nB)
  await A.page.screenshot({ path: `${OUT}/s0-home.png`, fullPage: true })
  await A.page.getByTestId('saal-ships').click()
  await A.page.waitForTimeout(500)
  await A.page.screenshot({ path: `${OUT}/s1-new.png` })
  await A.page.getByTestId('match-search').fill(nB.slice(0, 6))
  await A.page.getByTestId(`match-pick-${nB}`).click()
  await A.page.getByTestId('match-go').click()
  await A.page.getByTestId('place-0').click(); await A.page.getByTestId('place-22').click()
  await A.page.waitForTimeout(400)
  await A.page.screenshot({ path: `${OUT}/s2-place.png` })
  await A.page.getByTestId('ships-random').click(); await A.page.getByTestId('ships-ready').click()
  await B.page.goto(A.page.url()); await B.page.getByTestId('ships-random').click(); await B.page.getByTestId('ships-ready').click()
  for (let i = 0; i < 24; i++) {
    for (const P of [A, B]) {
      if ((await P.page.getByTestId('table').getAttribute('data-turn')) === '1') {
        await P.page.getByTestId(`enemy-${(i * 7 + (P === A ? 3 : 5)) % 100}`).click().catch(() => {})
        await P.page.waitForTimeout(250)
      }
    }
  }
  await A.page.waitForTimeout(800)
  await A.page.screenshot({ path: `${OUT}/s3-battle.png` })
})
