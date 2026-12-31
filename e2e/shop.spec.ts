import { expect, test } from '@playwright/test'
import { login, phone, tester } from './helpers'

test('Shop: Sölden-Edition ansehen, Würfeltisch kaufen und beim Kniffel sehen', async ({ browser }) => {
  const A = await phone(browser); const p = A.page
  await login(p, tester())
  const shot = async (n: string) => { if (process.env.SHOT) { await p.waitForTimeout(500); await p.screenshot({ path: `${process.env.SHOT}-${n}.png` }) } }
  await p.goto('/#/shop')
  await p.getByTestId('tab-soelden').click()
  await expect(p.getByTestId('shop-soelden').locator('[data-testid^="item-"]')).toHaveCount(10)
  await shot('soelden')
  await p.getByTestId('tab-saal').click()
  await expect(p.getByTestId('item-fleet:pirat')).toBeVisible()
  await expect(p.getByTestId('item-ptable:gold')).toBeVisible()
  if (process.env.SHOT) { await p.getByTestId('item-fleet:pirat').scrollIntoViewIfNeeded(); await shot('flotten') }
  // Der Testaccount hat 500 Coins: ein günstiger Würfeltisch (Preise der Sölden-Edition können sich ändern)
  await p.getByTestId('item-felt:gruen').click()
  await p.getByTestId('buy').click({ timeout: 10_000 })
  await expect(p.getByTestId('item-felt:gruen')).toContainText('AKTIV')
  await p.goto('/#/local/bot')
  await expect(p.getByTestId('felt')).toBeAttached()
  await expect(p.getByTestId('dice')).toBeVisible()
  await shot('tisch')
  if (process.env.SHOT) {
    await p.goto('/#/')
    for (const b of ['soelden', 'himmel', 'schnee', 'zucker', 'mandarine', 'gluehen', 'huette', 'minze']) {
      await p.evaluate(([x, hell]) => { document.querySelector('.app-bg')!.className = `app-bg bg-${x}`; document.documentElement.classList.toggle('hell', hell as boolean) }, [b, !['gluehen', 'huette'].includes(b)] as const)
      await shot(`bg-${b}`)
    }
  }
  expect(A.errors).toEqual([])
})
