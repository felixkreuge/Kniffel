import { expect, test } from '@playwright/test'
import { phone, register, uniq } from './helpers'

test('Schocken zu dritt (Kurzvariante) bis zum Ende', async ({ browser }) => {
  test.setTimeout(900_000)
  const [A, B, C] = [await phone(browser), await phone(browser), await phone(browser)]
  const n = [uniq('e2eW'), uniq('e2eX'), uniq('e2eY')]
  await register(A.page, n[0]); await register(B.page, n[1]); await register(C.page, n[2])
  await A.page.getByTestId('saal-schocken').click()
  await A.page.getByText('Zwei Halbzeiten + Finale').click() // aus → Kurzvariante
  for (const x of [n[1], n[2]]) {
    await A.page.getByTestId('match-search').fill(x.slice(0, 6))
    await A.page.getByTestId(`match-pick-${x}`).click()
  }
  await A.page.getByTestId('match-go').click()
  await expect(A.page.getByTestId('schocken-players')).toBeVisible()
  const url = A.page.url()
  await B.page.goto(url); await C.page.goto(url)
  await expect(B.page.getByTestId('schocken-players')).toContainText(n[0])

  let turns = 0
  for (let i = 0; i < 3000 && turns < 400; i++) {
    if (await A.page.getByTestId('result-title').isVisible()) break
    let moved = false
    for (const P of [A, B, C]) {
      const t = P.page.getByTestId('table')
      if ((await t.getAttribute('data-turn')) !== '1') continue
      const rn = Number(await t.getAttribute('data-rollno'))
      // Strategie: einmal würfeln, dann stehen (beim Ersten max. 1 Wurf → alle 1 Wurf)
      if (rn === 0) await P.page.getByTestId('schocken-roll').click({ timeout: 3000 }).catch(() => {})
      else await P.page.getByTestId('schocken-stand').click({ timeout: 3000 }).catch(() => {})
      await P.page.waitForTimeout(700)
      moved = true; turns++
      if (process.env.SHOTS && turns === 8) await P.page.screenshot({ path: `${process.env.SHOTS}/sch1.png` })
      break
    }
    if (!moved) await A.page.waitForTimeout(250)
  }
  await expect(A.page.getByTestId('result-title')).toBeVisible({ timeout: 30_000 })
  await expect(B.page.getByTestId('result-title')).toBeVisible({ timeout: 30_000 })
  const titles = [await A.page.getByTestId('result-title').textContent(), await B.page.getByTestId('result-title').textContent(), await C.page.getByTestId('result-title').textContent()]
  expect(titles.filter((t) => t?.includes('SIEG')).length).toBe(2)
  await expect(A.page.getByText('zahlt die Runde 🍺')).toBeVisible()
  expect([...A.errors, ...B.errors, ...C.errors]).toEqual([])
})
