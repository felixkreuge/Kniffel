import { expect, test } from '@playwright/test'
import { phone, playTurn, register, uniq } from './helpers'

test('Zwei Handys spielen ein komplettes Live-Duell per Code', async ({ browser }) => {
  const A = await phone(browser)
  const B = await phone(browser)
  const nameA = uniq('e2eA')
  const nameB = uniq('e2eB')
  await register(A.page, nameA)
  await register(B.page, nameB)

  // A erstellt Spiel mit Code
  await A.page.getByTestId('code-btn').click()
  await A.page.getByTestId('pick-kniffel').click()
  await A.page.getByTestId('create-duel').click()
  const code = (await A.page.getByTestId('game-code').textContent())!.trim()
  expect(code).toMatch(/^[A-Z0-9]{4}$/)

  // B tritt per Code bei
  await B.page.getByTestId('code-input').fill(code.toLowerCase())
  await B.page.getByTestId('join-btn').click()
  await expect(B.page.getByTestId('roll')).toBeVisible()
  // A wechselt live vom Warteraum ins Spiel
  await expect(A.page.getByTestId('roll')).toBeVisible()

  let turns = 0
  while (turns < 26) {
    const aTurn = (await A.page.getByTestId('table').getAttribute('data-turn')) === '1'
    const bTurn = (await B.page.getByTestId('table').getAttribute('data-turn')) === '1'
    if (aTurn === bTurn) { await A.page.waitForTimeout(300); continue }
    const [me, other] = aTurn ? [A.page, B.page] : [B.page, A.page]
    await playTurn(me, 1 + (turns % 3))
    turns++
    if (turns < 26) await expect(other.getByTestId('table')).toHaveAttribute('data-turn', '1', { timeout: 20_000 }) // Realtime-Wechsel
  }

  await expect(A.page.getByTestId('result-title')).toBeVisible()
  await expect(B.page.getByTestId('result-title')).toBeVisible()
  const tA = await A.page.getByTestId('result-title').textContent()
  const tB = await B.page.getByTestId('result-title').textContent()
  expect([tA, tB].sort().join('|')).toMatch(/SIEG.*\|Verloren|Unentschieden!\|Unentschieden!/)
  // Belohnung: beide bekommen Coins + XP, Level steigt
  await expect(A.page.getByTestId('reward')).toContainText('COINS')
  await expect(B.page.getByTestId('reward')).toContainText('XP')

  // Statistik zeigt das Spiel
  await A.page.goto('/#/stats')
  await expect(A.page.getByTestId('stats')).toContainText('Glücks-Check')
  await expect(A.page.getByTestId('stats')).toContainText(nameB)

  // Revanche: A startet, B kommt per Button nach
  await A.page.goBack()
  await A.page.getByTestId('rematch').click()
  await expect(A.page.getByTestId('roll')).toBeVisible()
  await B.page.getByTestId('rematch').click()
  await expect(B.page.getByTestId('roll')).toBeVisible()
  expect(A.page.url().split('/game/')[1]).toBe(B.page.url().split('/game/')[1])

  expect(A.errors).toEqual([])
  expect(B.errors).toEqual([])
})
