import { expect, test } from '@playwright/test'
import { phone, register, uniq } from './helpers'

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
