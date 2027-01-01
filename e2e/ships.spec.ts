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
  await A.page.getByTestId('ships-mode-extras').click()
  await A.page.getByTestId('stake-100').click()
  await A.page.getByTestId('match-search').fill(nB.slice(0, 6))
  await A.page.getByTestId(`match-pick-${nB}`).click()
  await A.page.getByTestId('match-go').click()
  await expect(A.page.getByTestId('ships-ready')).toBeVisible()

  // B sieht das Spiel auf der Startseite
  await expect(B.page.getByTestId('matches-list')).toContainText('Schiffe versenken', { timeout: 15_000 })
  await B.page.getByTestId('matches-list').getByText('Schiffe versenken').click()

  // A stellt per Hand um: antippen dreht, ziehen verschiebt, nichts darf sich berühren
  const ship = A.page.getByTestId('place').locator('[data-ship]').last() // U-Boot (2)
  const lage = async () => { const [, x, y, d] = (await ship.getAttribute('data-ship'))!.split(':'); return { x: +x, y: +y, d } }
  const grab = async () => { const b = (await A.page.getByTestId('place').boundingBox())!; const { x, y, d } = await lage(); const u = b.width / 10; return { u, b, px: b.x + (x + (d === 'h' ? 1 : 0.5)) * u, py: b.y + (y + (d === 'v' ? 1 : 0.5)) * u } }
  const before = await lage()
  let g = await grab()
  await A.page.mouse.click(g.px, g.py)
  await expect.poll(async () => (await lage()).d).not.toBe(before.d)
  g = await grab()
  const mid = await lage()
  await A.page.mouse.move(g.px, g.py); await A.page.mouse.down()
  await A.page.mouse.move(g.b.x + (mid.x < 5 ? 8 : 2) * g.u, g.py, { steps: 5 }); await A.page.mouse.up()
  const after = await lage()
  expect(Number.isInteger(after.x) && Number.isInteger(after.y)).toBe(true) // eingerastet
  await A.page.getByTestId('ships-random').click()
  await A.page.getByTestId('ships-ready').click()
  await B.page.getByTestId('ships-random').click()
  await B.page.getByTestId('ships-ready').click()
  await expect(A.page.getByTestId('ships-status')).toBeVisible({ timeout: 15_000 })
  await expect(B.page.getByTestId('ships-status')).toBeVisible({ timeout: 15_000 })

  // Extras: je einmal, Aufklärer beendet den Zug nicht. Danach schießen, bis einer gewinnt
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
    if (await A.page.getByTestId('ships-done').isVisible() || await B.page.getByTestId('ships-done').isVisible()) break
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
  // erst die Karte mit beiden Flotten, dann das Ergebnis
  for (const P of [A, B]) await P.page.getByTestId('ships-done').click({ timeout: 20_000 })
  await expect(A.page.getByTestId('result-title')).toBeVisible({ timeout: 20_000 })
  await expect(B.page.getByTestId('result-title')).toBeVisible({ timeout: 20_000 })
  const tA = await A.page.getByTestId('result-title').textContent()
  const tB = await B.page.getByTestId('result-title').textContent()
  expect([tA, tB].sort().join('|')).toMatch(/SIEG.*\|Verloren/)
  await expect((tA?.includes('SIEG') ? A : B).page.getByTestId('reward')).toContainText('Pott')

  // Pott korrekt: Gewinner +100 netto (+Siegprämie), Verlierer −100 (+Trostpreis)
  await A.page.goto('/#/'); await B.page.goto('/#/')
  const total = (await coins(A.page)) + (await coins(B.page))
  expect(total).toBe(1000 + 40 + 10) // Startguthaben + Sieg- und Teilnahmeprämie, Pott neutral
  expect([...A.errors, ...B.errors]).toEqual([])
})

test('Schiffe versenken per Link + Aufgeben', async ({ browser }) => {
  const A = await phone(browser); const B = await phone(browser)
  await login(A.page, tester()); await login(B.page, tester())
  await A.page.getByTestId('saal-ships').click()
  await A.page.getByTestId('match-code').click()
  const code = (await A.page.getByTestId('share-link').getAttribute('data-code'))!
  await B.page.goto(`/#/join/${code}`)
  await expect(B.page.getByTestId('ships-ready')).toBeVisible({ timeout: 15_000 })
  await expect(A.page.getByTestId('ships-ready')).toBeVisible({ timeout: 15_000 })
  await B.page.getByTestId('menu').click()
  await B.page.getByTestId('forfeit').click()
  await expect(A.page.getByTestId('result-title')).toHaveText(/SIEG/, { timeout: 15_000 })
  await expect(A.page.getByText('Keine Siegprämie: zu früh aufgegeben')).toBeVisible()
})
