import { expect, test } from '@playwright/test'
import { phone, register, uniq } from './helpers'
const OUT = process.env.SHOTS
test.skip(!OUT, 'nur für Screenshots')
test('Casino-Paket Screens', async ({ browser }) => {
  test.setTimeout(200_000)
  const A = await phone(browser)
  await register(A.page, uniq('e2eS'))
  const shot = (n: string) => A.page.screenshot({ path: `${OUT}/p-${n}.png` })
  await A.page.goto('/#/casino'); await A.page.waitForTimeout(900); await shot('1lobby')
  await A.page.goto('/#/casino/crash'); await A.page.getByRole('button', { name: '10×' }).click(); await A.page.getByTestId('spin').click(); await A.page.waitForTimeout(2600); await shot('2crash')
  await A.page.goto('/#/casino/mines'); await A.page.getByTestId('spin').click(); await A.page.getByTestId('cell-6').click(); await A.page.waitForTimeout(500); await A.page.getByTestId('cell-18').click().catch(() => {}); await A.page.waitForTimeout(700); await shot('3mines')
  await A.page.goto('/#/casino/plinko'); await A.page.getByTestId('spin').click(); await A.page.waitForTimeout(900); await shot('4plinko')
  await A.page.goto('/#/casino/blackjack'); await A.page.getByTestId('spin').click(); await A.page.waitForTimeout(900); await shot('5bj')
  await A.page.goto('/#/casino/scratch'); await A.page.getByTestId('spin').click(); await A.page.waitForTimeout(600)
  const c = (await A.page.getByTestId('scratch-card').boundingBox())!
  await A.page.mouse.move(c.x + 30, c.y + 40); await A.page.mouse.down()
  for (let i = 0; i < 12; i++) await A.page.mouse.move(c.x + 30 + i * 20, c.y + 40 + (i % 2) * 60, { steps: 3 })
  await A.page.mouse.up(); await shot('6scratch')
  await A.page.goto('/#/casino/bears'); await A.page.waitForTimeout(1200); await shot('7bears')
  await A.page.goto('/#/casino/dicepoker'); await A.page.getByTestId('spin').click(); await A.page.waitForTimeout(1000); await shot('8dp')
  await A.page.goto('/#/casino/hilo'); await A.page.getByTestId('spin').click(); await A.page.waitForTimeout(800); await shot('9hilo')
})
