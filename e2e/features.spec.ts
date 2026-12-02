import { expect, test } from '@playwright/test'
import { phone, playTurn, register, uniq } from './helpers'

test('Login, Kabine, Herausforderung, Aufgeben, Logout/Login', async ({ browser }) => {
  const A = await phone(browser)
  const B = await phone(browser)
  const nameA = uniq('e2eC')
  const nameB = uniq('e2eD')
  await register(A.page, nameA)
  await register(B.page, nameB)

  // Doppelter Name wird abgelehnt
  const C = await phone(browser)
  await C.page.goto('/#/login')
  await C.page.getByRole('button', { name: 'Neu hier' }).click()
  await C.page.getByLabel('Benutzername').fill(nameA.toUpperCase())
  await C.page.getByLabel(/Passwort/).fill('geheim1')
  await C.page.getByRole('button', { name: 'Account erstellen' }).click()
  await expect(C.page.getByRole('alert')).toHaveText('Der Name ist schon vergeben')
  // Falsches Passwort
  await C.page.getByRole('button', { name: 'Einloggen' }).click()
  await C.page.getByLabel(/Passwort/).fill('falsch!')
  await C.page.getByRole('button', { name: 'Los geht’s' }).click()
  await expect(C.page.getByRole('alert')).toHaveText('Benutzername oder Passwort falsch')

  // Kabine: Becher + Würfel wählen
  await A.page.goto('/#/locker')
  await A.page.getByTestId('cup-gold').click()
  await expect(A.page.getByTestId('cup-gold')).toContainText('AKTIV')
  await A.page.getByRole('button', { name: 'Würfel', exact: true }).click()
  await A.page.getByTestId('preset-galaxy').click()
  await A.page.getByTestId('save-dice').click()
  await expect(A.page.getByTestId('save-dice')).toHaveText('Gespeichert ✓')
  await A.page.reload()
  await expect(A.page.getByTestId('cup-gold')).toContainText('AKTIV')

  // A fordert B direkt heraus → B bekommt Live-Benachrichtigung
  await A.page.goto('/#/')
  await A.page.getByTestId('challenge-btn').click()
  await A.page.getByTestId('search-user').fill(nameB.slice(0, 6))
  await A.page.getByTestId(`challenge-${nameB}`).click()
  await expect(A.page.getByTestId('roll')).toBeVisible()
  await expect(B.page.getByText(`${nameA} fordert dich heraus`)).toBeVisible()
  await expect(B.page.getByText(`vs ${nameA}`)).toBeVisible()
  await B.page.getByText(`vs ${nameA}`).click()
  await expect(B.page.getByTestId('roll')).toBeVisible()

  // Einen Zug spielen, dann gibt B auf
  await expect(A.page.getByTestId('table')).toHaveAttribute('data-busy', '0')
  const aTurn = (await A.page.getByTestId('table').getAttribute('data-turn')) === '1'
  await playTurn(aTurn ? A.page : B.page, 2)
  await B.page.getByTestId('menu').click()
  await B.page.getByTestId('forfeit').click()
  await expect(B.page.getByTestId('result-title')).toHaveText(/Verloren/)
  await expect(A.page.getByTestId('result-title')).toHaveText(/SIEG/)

  // Logout & Login mit Benutzername (Groß/klein egal)
  await A.page.goto('/#/profil')
  await A.page.getByTestId('logout').click()
  await expect(A.page.getByRole('button', { name: 'Los geht’s' })).toBeVisible()
  await A.page.getByLabel('Benutzername').fill(nameA.toUpperCase())
  await A.page.getByLabel(/Passwort/).fill('geheim1')
  await A.page.getByRole('button', { name: 'Los geht’s' }).click()
  await expect(A.page.getByText('Laufende Spiele').or(A.page.getByText('Mehr Modi'))).toBeVisible()

  // Session bleibt nach Reload
  await A.page.reload()
  await expect(A.page.getByText('Mehr Modi')).toBeVisible()
  expect([...A.errors, ...B.errors, ...C.errors]).toEqual([])
})

test('Solo-Training und Bot-Spiel laufen', async ({ browser }) => {
  const A = await phone(browser)
  await register(A.page, uniq('e2eE'))
  await A.page.getByTestId('mode-solo').click()
  for (let i = 0; i < 3; i++) await playTurn(A.page, 3)
  await A.page.goto('/#/')
  await A.page.getByTestId('mode-bot').click()
  await playTurn(A.page, 2)
  // Bot zieht selbst und gibt den Zug zurück
  await expect(A.page.getByTestId('table')).toHaveAttribute('data-turn', '0')
  await expect(A.page.getByTestId('table')).toHaveAttribute('data-turn', '1', { timeout: 30_000 })
  // Bot hat eingetragen: seine Spalte hat jetzt einen Wert
  await playTurn(A.page, 1)
  expect(A.errors).toEqual([])
})
