import { Page, expect, test } from '@playwright/test'
import { phone, register, uniq } from './helpers'

const coins = async (p: Page) => Number((await p.getByTestId('coins').first().textContent())!.replace(/\./g, ''))

test('Schiffe versenken: komplettes Live-Spiel mit Einsatz', async ({ browser }) => {
  test.setTimeout(600_000)
  const A = await phone(browser); const B = await phone(browser)
  const nA = uniq('e2eS'); const nB = uniq('e2eT')
  await register(A.page, nA); await register(B.page, nB)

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

  // Systematisch schießen, bis einer gewinnt
  const next = { A: 0, B: 0 }
  for (let i = 0; i < 1500; i++) {
    if (await A.page.getByTestId('result-title').isVisible() || await B.page.getByTestId('result-title').isVisible()) break
    let moved = false
    for (const [key, P] of [['A', A], ['B', B]] as const) {
      if ((await P.page.getByTestId('table').getAttribute('data-turn')) !== '1') continue
      const c = next[key]++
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
  await register(A.page, uniq('e2eU')); await register(B.page, uniq('e2eV'))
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
