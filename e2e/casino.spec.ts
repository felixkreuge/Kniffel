import { Page, expect, test } from '@playwright/test'
import { phone, register, uniq } from './helpers'

const coins = async (p: Page) => Number((await p.getByTestId('coins').first().textContent())!.replace(/\./g, ''))

test('Casino: Tagesrad, Slots, Roulette, Glücksrad, Über/Unter, Münzwurf', async ({ browser }) => {
  const A = await phone(browser)
  await register(A.page, uniq('e2eK'))
  await A.page.getByTestId('nav-Casino').click()
  expect(await coins(A.page)).toBe(500)

  // Tägliches Gratis-Glücksrad: genau einmal
  await A.page.getByTestId('daily-card').click()
  await A.page.getByTestId('daily-spin').click()
  await expect(A.page.getByTestId('daily-won')).toBeVisible({ timeout: 10_000 })
  const won = Number((await A.page.getByTestId('daily-won').textContent())!.replace(/\D/g, ''))
  await expect.poll(() => coins(A.page)).toBe(500 + won)
  await expect(A.page.getByTestId('daily-spin')).toBeDisabled()
  await A.page.keyboard.press('Escape')
  await A.page.reload()
  await expect(A.page.getByTestId('daily-card')).toContainText('Morgen wieder')

  const games: [string, (p: Page) => Promise<void>][] = [
    ['slots', async () => {}],
    ['wheel', async () => {}],
    ['overunder', async (p) => { await p.getByTestId('pick-seven').click() }],
    ['coinflip', async (p) => { await p.getByTestId('pick-zahl').click() }],
    ['roulette', async (p) => { await p.getByTestId('bet-red').click(); await p.getByTestId('bet-number17').click() }],
  ]
  for (const [g, setup] of games) {
    await A.page.goto(`/#/casino/${g}`)
    const before = await coins(A.page)
    await setup(A.page)
    await A.page.getByTestId('spin').click()
    const resultId = g === 'slots' ? 'slot-result' : g === 'roulette' ? 'roulette-result' : 'game-result'
    await expect(A.page.getByTestId('spin')).toBeEnabled({ timeout: 45_000 })
    await expect(A.page.getByTestId(resultId)).not.toBeEmpty({ timeout: 10_000 })
    const after = await coins(A.page)
    expect(after, `${g}: Coins müssen sich ändern oder gleich bleiben, aber nie negativ`).toBeGreaterThanOrEqual(0)
    expect(Math.abs(after - before)).toBeLessThan(10_000)
  }
  // Roulette: während das Rad dreht, ist nur der Einsatz weg – Gewinn erst nach dem Stopp
  await A.page.goto('/#/casino/roulette')
  await A.page.getByRole('button', { name: 'Löschen' }).click()
  await A.page.waitForTimeout(1200) // Zähl-Animation abwarten
  const b0 = await coins(A.page)
  await A.page.getByTestId('bet-red').click()
  await A.page.getByTestId('bet-black').click()
  await A.page.getByTestId('spin').click()
  await expect.poll(() => coins(A.page), { timeout: 2000 }).toBe(b0 - 10) // Einsatz weg
  for (const wait of [800, 1000]) {
    await A.page.waitForTimeout(wait)
    expect(await coins(A.page), 'Coins verraten das Ergebnis nicht vorzeitig').toBe(b0 - 10)
    await expect(A.page.getByTestId('roulette-result')).toBeEmpty()
  }
  await expect(A.page.getByTestId('roulette-result')).not.toBeEmpty({ timeout: 8000 })

  // Goldener Bär Deluxe: Linien wählen, drehen, Bilanz stimmt (Coins erst nach allen Animationen)
  await A.page.goto('/#/casino/deluxe')
  await A.page.getByTestId('lines-5').click()
  await A.page.waitForTimeout(1200)
  const d0 = await coins(A.page)
  await A.page.getByTestId('spin').click()
  await expect.poll(() => coins(A.page), { timeout: 10_000 }).toBe(d0 - 5)
  await expect(A.page.getByTestId('spin')).toBeEnabled({ timeout: 90_000 })
  await expect(A.page.getByTestId('deluxe-result')).not.toBeEmpty()
  await A.page.waitForTimeout(1200)
  const d1 = await coins(A.page)
  expect(d1).toBeGreaterThanOrEqual(d0 - 5)

  // Casino-Statistik zeigt Bilanz & Spiele
  await A.page.goto('/#/stats')
  await A.page.getByTestId('stats-casino').click()
  await expect(A.page.getByTestId('casino-stats')).toContainText('CASINO-BILANZ')
  await expect(A.page.getByTestId('casino-stats')).toContainText('Goldener Bär Deluxe')
  await expect(A.page.getByTestId('casino-stats')).toContainText('Roulette')
  await expect(A.page.getByTestId('casino-stats')).toContainText('Wann hättest du aufhören sollen?')
  await A.page.goto('/#/casino/deluxe')

  // Nach Reload stimmt der Kontostand mit dem Server überein
  await A.page.waitForTimeout(1200) // Zähl-Animation abwarten
  const local = await coins(A.page)
  await A.page.reload()
  await expect.poll(() => coins(A.page)).toBe(local)
  expect(A.errors).toEqual([])
})
