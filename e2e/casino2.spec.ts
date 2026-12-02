import { Page, expect, test } from '@playwright/test'
import { phone, register, uniq } from './helpers'

const coins = async (p: Page) => Number((await p.getByTestId('coins').first().textContent())!.replace(/\./g, ''))

test('Neue Casino-Spiele: je eine Runde', async ({ browser }) => {
  test.setTimeout(300_000)
  const A = await phone(browser)
  await register(A.page, uniq('e2eN'))
  await A.page.getByTestId('nav-Casino').click()
  await expect(A.page.getByTestId('jackpot')).toContainText('JACKPOT')

  // Rakete mit Auto-Ausstieg 1,5×
  await A.page.goto('/#/casino/crash')
  await A.page.getByRole('button', { name: '1,5×' }).click()
  await A.page.getByTestId('spin').click()
  await expect(A.page.getByTestId('crash-screen')).toContainText(/Ausgestiegen|EXPLODIERT/, { timeout: 30_000 })

  // Rakete manuell aussteigen
  await A.page.getByRole('button', { name: 'Aus', exact: true }).click()
  await A.page.getByTestId('spin').click()
  const cash = A.page.getByTestId('cashout')
  if (await cash.isVisible({ timeout: 2000 }).catch(() => false)) await cash.click().catch(() => {})
  await expect(A.page.getByTestId('crash-screen')).toContainText(/Ausgestiegen|EXPLODIERT/, { timeout: 30_000 })

  // Minenfeld
  await A.page.goto('/#/casino/mines')
  await A.page.getByTestId('spin').click()
  await A.page.getByTestId('cell-12').click()
  // entweder Bombe (Ergebnis da) oder sicher → Einsacken wird aktiv
  await expect.poll(async () => (await A.page.getByTestId('game-result').textContent()) || ((await A.page.getByTestId('cashout').isEnabled().catch(() => false)) ? 'cash' : ''), { timeout: 10_000 }).not.toBe('')
  const co = A.page.getByTestId('cashout')
  if (await co.isVisible().catch(() => false) && await co.isEnabled().catch(() => false)) await co.click()
  await expect(A.page.getByTestId('game-result')).not.toBeEmpty({ timeout: 10_000 })
  await expect(A.page.getByTestId('mines-grid')).toContainText('💣')

  // Plinko
  await A.page.goto('/#/casino/plinko')
  await A.page.getByTestId('risk-high').click()
  await A.page.getByTestId('spin').click()
  await expect(A.page.getByTestId('game-result')).not.toBeEmpty({ timeout: 10_000 })

  // Höher/Tiefer
  await A.page.goto('/#/casino/hilo')
  await A.page.getByTestId('spin').click()
  const up = A.page.getByTestId('guess-up')
  await (await up.isEnabled() ? up : A.page.getByTestId('guess-down')).click()
  await A.page.waitForTimeout(800)
  const hc = A.page.getByTestId('cashout')
  if (await hc.isVisible().catch(() => false) && await hc.isEnabled().catch(() => false)) await hc.click()
  await expect(A.page.getByTestId('game-result')).not.toBeEmpty({ timeout: 10_000 })

  // Blackjack
  await A.page.goto('/#/casino/blackjack')
  await A.page.getByTestId('spin').click()
  for (let i = 0; i < 4; i++) {
    // warten: entweder Knöpfe da (Runde offen) oder Ergebnis (z. B. Blackjack sofort)
    await expect.poll(async () => (await A.page.getByTestId('game-result').textContent()) || ((await A.page.getByTestId('bj-stand').isVisible()) ? 'open' : ''), { timeout: 10_000 }).not.toBe('')
    if (await A.page.getByTestId('bj-stand').isVisible()) await A.page.getByTestId('bj-stand').click({ timeout: 3000 }).catch(() => {}); else break
    await A.page.waitForTimeout(400)
  }
  await expect(A.page.getByTestId('game-result')).not.toBeEmpty({ timeout: 10_000 })

  // Würfelpoker: 2 Würfel halten, nachwürfeln
  await A.page.goto('/#/casino/dicepoker')
  await A.page.getByTestId('spin').click()
  await A.page.getByTestId('dp-player').getByRole('button').first().click()
  await A.page.getByTestId('dp-reroll').click()
  await expect(A.page.getByText(/Gewonnen!|Unentschieden|Die Bank gewinnt/)).toBeVisible({ timeout: 15_000 })

  // Rubbellos
  await A.page.goto('/#/casino/scratch')
  await A.page.getByTestId('ticket-10').click()
  await A.page.getByTestId('spin').click()
  await A.page.getByTestId('reveal').click()
  await expect(A.page.getByTestId('game-result')).not.toBeEmpty()

  // Kontostand nach Reload = Server
  await A.page.waitForTimeout(1500)
  const local = await coins(A.page)
  await A.page.reload()
  await expect.poll(() => coins(A.page)).toBe(local)

  // Statistik kennt die neuen Spiele
  await A.page.goto('/#/stats')
  await A.page.getByTestId('stats-casino').click()
  await expect(A.page.getByTestId('casino-stats')).toContainText('Rakete')
  await expect(A.page.getByTestId('casino-stats')).toContainText('Rubbellose')
  expect(A.errors).toEqual([])
})

test('Coin-Duell zwischen zwei Handys', async ({ browser }) => {
  const A = await phone(browser); const B = await phone(browser)
  const nA = uniq('e2eO'); const nB = uniq('e2eP')
  await register(A.page, nA); await register(B.page, nB)
  await A.page.goto('/#/casino/duel'); await B.page.goto('/#/casino/duel')
  await A.page.getByTestId('duel-search').fill(nB.slice(0, 6))
  await A.page.getByTestId(`duel-pick-${nB}`).click()
  await A.page.getByRole('button', { name: '100', exact: true }).click()
  await A.page.getByTestId('duel-send').click()
  await expect(A.page.getByTestId('duel-outgoing')).toBeVisible()
  await expect(B.page.getByTestId('duel-incoming')).toContainText(nA, { timeout: 15_000 })
  await B.page.getByTestId('duel-accept').click()
  await expect(B.page.getByTestId('duel-show')).toBeVisible()
  await expect(A.page.getByTestId('duel-show')).toBeVisible({ timeout: 15_000 })
  await expect(B.page.getByTestId('duel-show')).toContainText(/GEWONNEN|Verloren/, { timeout: 15_000 })
  await A.page.waitForTimeout(4000)
  await A.page.reload(); await B.page.reload()
  const total = (await coins(A.page)) + (await coins(B.page))
  expect(total).toBe(1000) // nichts geht verloren, nichts kommt dazu
  expect([...A.errors, ...B.errors]).toEqual([])
})

test('Bärenrennen: wetten und Rennen sehen', async ({ browser }) => {
  test.setTimeout(150_000)
  const A = await phone(browser); const B = await phone(browser)
  await register(A.page, uniq('e2eQ')); await register(B.page, uniq('e2eR'))
  await A.page.goto('/#/casino/bears'); await B.page.goto('/#/casino/bears')
  await expect(A.page.getByTestId('race-countdown')).toBeVisible()
  // Bei weniger als 5 s Restzeit auf das nächste Rennen warten
  await expect.poll(async () => Number((await A.page.getByTestId('race-countdown').textContent() ?? '0s').replace('s', '')), { timeout: 70_000 }).toBeGreaterThan(5)
  await A.page.getByTestId('bear-0').click()
  await A.page.getByTestId('race-bet').click()
  await expect(B.page.getByTestId('race-bets')).toContainText('Bruno', { timeout: 15_000 })
  await expect(A.page.getByTestId('race-status')).toContainText('Rennen läuft', { timeout: 70_000 })
  await expect(A.page.getByTestId('race-status')).toContainText('Sieger', { timeout: 20_000 })
  await expect(B.page.getByTestId('race-status')).toContainText(/Sieger|Rennen läuft/, { timeout: 20_000 })
  expect([...A.errors, ...B.errors]).toEqual([])
})
