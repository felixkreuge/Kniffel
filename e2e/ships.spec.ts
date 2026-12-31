import { Page, expect, test } from '@playwright/test'
import { phone, login, tester, pickShot } from './helpers'

const coins = async (p: Page) => Number((await p.getByTestId('coins').first().textContent())!.replace(/\./g, ''))

test('Schiffe versenken: komplettes Live-Spiel mit Einsatz', async ({ browser }) => {
  test.setTimeout(600_000)
  const A = await phone(browser); const B = await phone(browser)
  const nA = tester(); const nB = tester()
  await login(A.page, nA); await login(B.page, nB)

  // A lädt B direkt ein, 100 Coins Einsatz
  await A.page.getByTestId('saal-ships').click()
  await A.page.getByTestId('stake-100').click()
  await A.page.getByTestId('match-search').fill(nB.slice(0, 6))
  await A.page.getByTestId(`match-pick-${nB}`).click()
  await A.page.getByTestId('match-go').click()
  await expect(A.page.getByTestId('ships-ready')).toBeVisible()

  // B sieht das Spiel auf der Startseite
  await expect(B.page.getByTestId('matches-list')).toContainText('Schiffe versenken', { timeout: 15_000 })
  await B.page.getByTestId('matches-list').getByText('Schiffe versenken').click()

  // A platziert per Hand: falscher Platz wird abgelehnt, dann Zufall
  await A.page.getByTestId('place-8').click() // 5er waagerecht ab x=8 passt nicht
  await expect(A.page.getByText('Passt nicht')).toBeVisible()
  await A.page.getByTestId('place-0').click() // 5er bei 0
  await A.page.getByTestId('ships-random').click()
  await A.page.getByTestId('ships-ready').click()
  await B.page.getByTestId('ships-random').click()
  await B.page.getByTestId('ships-ready').click()
  await expect(A.page.getByTestId('ships-status')).toBeVisible({ timeout: 15_000 })
  await expect(B.page.getByTestId('ships-status')).toBeVisible({ timeout: 15_000 })

  // Extras: je einmal, Aufklärer beendet den Zug nicht. Danach schießen, bis einer gewinnt
  test.setTimeout(600_000)
  const turn = async () => { for (;;) { for (const P of [A, B]) if ((await P.page.getByTestId('table').getAttribute('data-turn')) === '1') return P; await A.page.waitForTimeout(100) } }
  const first = await turn()
  await first.page.getByTestId('extra-radar').click()
  await first.page.getByTestId('enemy-44').click()
  await expect(first.page.getByTestId('enemy-scan')).toHaveAttribute('data-found', /\d/)
  await expect(first.page.getByTestId('extra-radar')).toHaveAttribute('data-used', '1')
  await expect(first.page.getByTestId('table')).toHaveAttribute('data-turn', '1')
  await first.page.getByTestId('extra-torpedo').click()
  await first.page.getByTestId('enemy-55').click()
  await expect(first.page.getByTestId('enemy-50')).toHaveAttribute('data-shot', /miss|hit|sunk/)
  const second = await turn()
  if (second !== first) {
    await second.page.getByTestId('extra-bomb').click()
    await second.page.getByTestId('enemy-44').click()
    for (const c of [34, 43, 44, 45, 54]) await expect(second.page.getByTestId(`enemy-${c}`)).toHaveAttribute('data-shot', /miss|hit|sunk/)
  }
  for (let i = 0; i < 1500; i++) {
    if (await A.page.getByTestId('result-title').isVisible() || await B.page.getByTestId('result-title').isVisible()) break
    let moved = false
    for (const P of [A, B]) {
      if ((await P.page.getByTestId('table').getAttribute('data-turn')) !== '1') continue
      const c = await pickShot(P.page)
      await P.page.getByTestId(`enemy-${c}`).click()
      await expect(P.page.getByTestId(`enemy-${c}`)).toHaveAttribute('data-shot', /miss|hit|sunk/, { timeout: 10_000 })
      moved = true
      break
    }
    if (!moved) await A.page.waitForTimeout(150)
  }
  await expect(A.page.getByTestId('result-title')).toBeVisible({ timeout: 20_000 })
  await expect(B.page.getByTestId('result-title')).toBeVisible({ timeout: 20_000 })
  const tA = await A.page.getByTestId('result-title').textContent()
  const tB = await B.page.getByTestId('result-title').textContent()
  expect([tA, tB].sort().join('|')).toMatch(/SIEG.*\|Verloren/)
  await expect((tA?.includes('SIEG') ? A : B).page.getByTestId('reward')).toContainText('inkl. Pott')

  // Pott korrekt: Gewinner +100 netto (+Siegprämie), Verlierer −100 (+Trostpreis)
  await A.page.goto('/#/'); await B.page.goto('/#/')
  const total = (await coins(A.page)) + (await coins(B.page))
  expect(total).toBe(1000 + 40 + 10) // Startguthaben + Sieg- und Teilnahmeprämie, Pott neutral
  expect([...A.errors, ...B.errors]).toEqual([])
})

test('Schiffe versenken per Code + Aufgeben', async ({ browser }) => {
  const A = await phone(browser); const B = await phone(browser)
  await login(A.page, tester()); await login(B.page, tester())
  await A.page.getByTestId('saal-ships').click()
  await A.page.getByTestId('match-code').click()
  const code = (await A.page.getByTestId('game-code').textContent())!.trim()
  await B.page.getByTestId('code-input').fill(code)
  await B.page.getByTestId('join-btn').click()
  await expect(B.page.getByTestId('ships-ready')).toBeVisible({ timeout: 15_000 })
  await expect(A.page.getByTestId('ships-ready')).toBeVisible({ timeout: 15_000 })
  await B.page.getByTestId('menu').click()
  await B.page.getByTestId('forfeit').click()
  await expect(A.page.getByTestId('result-title')).toHaveText(/SIEG/, { timeout: 15_000 })
  await expect(A.page.getByText('Keine Siegprämie: zu früh aufgegeben')).toBeVisible()
})
