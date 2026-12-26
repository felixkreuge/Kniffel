import { expect, test } from '@playwright/test'
import { phone, playTurn, register, uniq } from './helpers'

test('Zettel: feste Punkte mit einem Tipp, Rest mit zwei, Stand übersteht Neuladen', async ({ browser }) => {
  const A = await phone(browser)
  await register(A.page, uniq('e2eZ'))
  await A.page.getByTestId('nav-Zettel').click()
  await A.page.getByTestId('zettel-guest').fill('Oma')
  await A.page.getByTestId('zettel-add-guest').click()
  await A.page.getByTestId('zettel-start').click()
  await A.page.getByTestId('z-fullHouse').click() // fest: sofort drin, Oma ist dran
  await expect(A.page.getByTestId('z-player-0')).toContainText('25')
  await expect(A.page.getByTestId('z-player-1')).toHaveAttribute('aria-pressed', 'true')
  await A.page.getByTestId('z-sixes').click()
  await A.page.getByTestId('z-val-18').click()
  await expect(A.page.getByTestId('z-player-1')).toContainText('18')
  await A.page.getByTestId('z-undo').click()
  await expect(A.page.getByTestId('z-player-1')).toContainText('0')
  await A.page.reload()
  await expect(A.page.getByTestId('z-player-0')).toContainText('25')
  expect(A.errors).toEqual([])
})

test('Herausfordern und Code: jedes Spiel wählbar, 6er gegen Bot startet mit 6 Würfeln', async ({ browser }) => {
  const A = await phone(browser)
  await register(A.page, uniq('e2eY'))
  await A.page.getByTestId('challenge-btn').click()
  for (const g of ['kniffel', 'ships', 'schocken', 'maumau', 'slf']) await expect(A.page.getByTestId(`pick-${g}`)).toBeVisible()
  await A.page.getByTestId('pick-maumau').click()
  await expect(A.page.getByTestId('match-search')).toBeVisible()
  await expect(A.page.getByRole('dialog')).toHaveCount(1) // Auswahl ist zugeklappt
  await A.page.getByTestId('sheet-close').click()
  await A.page.getByTestId('saal-kniffel6').click()
  await A.page.getByTestId('duelmode-bot').click()
  await A.page.getByTestId('kniffel-start').click()
  await A.page.getByTestId('roll').click()
  await expect(A.page.getByTestId('table')).toHaveAttribute('data-rollno', '1')
  await expect(A.page.getByTestId('dice').getByRole('button')).toHaveCount(6)
  expect(A.errors).toEqual([])
})

test('6er-Kniffel online: Herausfordern, würfeln, eintragen', async ({ browser }) => {
  const [A, B] = [await phone(browser), await phone(browser)]
  const [nA, nB] = [uniq('e2eX'), uniq('e2eW')]
  await register(A.page, nA); await register(B.page, nB)
  await A.page.getByTestId('challenge-btn').click()
  await A.page.getByTestId('pick-kniffel6').click()
  await A.page.getByTestId('duelmode-duel').click()
  await A.page.getByTestId('search-user').fill(nB)
  await A.page.getByTestId(`challenge-${nB}`).click()
  await A.page.getByTestId('challenge-go').click()
  await B.page.getByText(`Live vs ${nA}`).click()
  for (const P of [A, B]) await expect(P.page.getByTestId('table')).toBeVisible()
  for (let t = 0; t < 2; t++) { // jeder einmal
    let P = A
    await expect.poll(async () => {
      for (const X of [A, B]) if ((await X.page.getByTestId('table').getAttribute('data-turn')) === '1') { P = X; return true }
      return false
    }, { timeout: 20_000 }).toBe(true)
    await playTurn(P.page, 2)
    await expect(P.page.getByTestId('open-count')).toBeVisible()
  }
  await expect(A.page.getByText('Runde 2/23')).toBeVisible()
  expect([...A.errors, ...B.errors]).toEqual([])
})

test('Zettel mit Account: abschicken, Mitspieler bestätigt, zählt in der Statistik', async ({ browser }) => {
  const [A, B] = [await phone(browser), await phone(browser)]
  const [nA, nB] = [uniq('e2eV'), uniq('e2eU')]
  await register(A.page, nA); await register(B.page, nB)
  await A.page.getByTestId('nav-Zettel').click()
  await A.page.getByTestId('zettel-search').fill(nB)
  await A.page.getByTestId(`zettel-pick-${nB}`).click()
  await A.page.getByTestId('zettel-guest').fill('Oma')
  await A.page.getByTestId('zettel-add-guest').click()
  await A.page.getByTestId('zettel-start').click()
  await A.page.getByTestId('z-largeStraight').click() // A führt mit 40
  const cats = ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes', 'threeKind', 'fourKind', 'fullHouse', 'smallStraight', 'largeStraight', 'kniffel', 'chance']
  for (const [i, open] of [cats.filter((c) => c !== 'largeStraight'), cats, cats].entries()) {
    for (const c of open) {
      await A.page.getByTestId(`z-player-${i}`).click()
      await A.page.getByTestId('z-strike').click()
      await A.page.getByTestId(`z-${c}`).click()
    }
  }
  await A.page.getByTestId('z-save').click()
  await expect(A.page.getByTestId('paper-card')).toContainText('wartet auf Bestätigung')
  await expect(B.page.getByTestId('paper-card')).toContainText('Stimmt der Zettel?', { timeout: 20_000 })
  await B.page.getByTestId('paper-yes').click()
  await expect(B.page.getByTestId('paper-card')).toHaveCount(0)
  await A.page.getByTestId('nav-Stats').click()
  await expect(A.page.getByTestId('stats')).toContainText('1S · 0N')
  expect([...A.errors, ...B.errors]).toEqual([])
})
