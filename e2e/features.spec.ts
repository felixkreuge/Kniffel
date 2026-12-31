import { expect, test } from '@playwright/test'
import { phone, playTurn, login, tester } from './helpers'

test('Login, Kabine, Herausforderung, Aufgeben, Logout/Login', async ({ browser }) => {
  const A = await phone(browser)
  const B = await phone(browser)
  const nameA = tester()
  const nameB = tester()
  await login(A.page, nameA)
  await login(B.page, nameB)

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

  // Shop: Startguthaben 500, Becher kaufen + ausrüsten, Gratis-Würfel ausrüsten
  await A.page.getByTestId('nav-Shop').click()
  await expect(A.page.getByTestId('coins').first()).toHaveText('500')
  await A.page.getByTestId('item-cup:gold').click()
  await expect(A.page.getByText('Erst ab Level 8')).toBeVisible()
  await A.page.keyboard.press('Escape')
  await A.page.goto('/#/shop')
  await A.page.getByTestId('item-cup:holz').click()
  await A.page.getByTestId('buy').click()
  await expect(A.page.getByTestId('item-cup:holz')).toContainText('AKTIV')
  await expect(A.page.getByTestId('coins').first()).toHaveText('100')
  await A.page.getByTestId('tab-dice').click()
  await A.page.getByTestId('item-dice:classic').click()
  await expect(A.page.getByTestId('item-dice:classic')).toContainText('AKTIV')
  await A.page.getByTestId('tab-bg').click()
  await A.page.getByTestId('item-bg:night').click()
  await expect(A.page.getByText('Dir fehlen 300 Coins')).toBeVisible()
  await A.page.reload()
  await expect(A.page.getByTestId('item-cup:holz')).toContainText('AKTIV')
  await expect(A.page.getByTestId('coins').first()).toHaveText('100')

  // A fordert B direkt heraus → B bekommt Live-Benachrichtigung
  await A.page.goto('/#/')
  await A.page.getByTestId('saal-kniffel').click()
  await A.page.getByTestId('search-user').fill(nameB.slice(0, 6))
  await A.page.getByTestId(`challenge-${nameB}`).click()
  await A.page.getByTestId('challenge-go').click()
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
  // Aufgabe in Runde 1: keine Coins (Anti-Farming)
  await expect(A.page.getByText('Keine Coins: zu früh aufgegeben')).toBeVisible()

  // Logout & Login mit Benutzername (Groß/klein egal)
  await A.page.goto('/#/profil')
  await A.page.getByTestId('logout').click()
  await expect(A.page.getByRole('button', { name: 'Los geht’s' })).toBeVisible()
  await A.page.getByLabel('Benutzername').fill(nameA.toUpperCase())
  await A.page.getByLabel(/Passwort/).fill('geheim1')
  await A.page.getByRole('button', { name: 'Los geht’s' }).click()
  await expect(A.page.getByTestId('friends-bar')).toBeVisible()

  // Session bleibt nach Reload
  await A.page.reload()
  await expect(A.page.getByTestId('friends-bar')).toBeVisible()
  expect([...A.errors, ...B.errors, ...C.errors]).toEqual([])
})

test('Solo-Training und Bot-Spiel laufen', async ({ browser }) => {
  const A = await phone(browser)
  await login(A.page, tester())
  await A.page.getByTestId('saal-kniffel').click()
  await A.page.getByTestId('duelmode-solo').click()
  await A.page.getByTestId('kniffel-start').click()
  for (let i = 0; i < 3; i++) await playTurn(A.page, 3)
  await A.page.goto('/#/')
  await A.page.getByTestId('saal-kniffel').click()
  await A.page.getByTestId('duelmode-bot').click()
  await A.page.getByTestId('kniffel-start').click()
  await playTurn(A.page, 2)
  // Bot zieht selbst und gibt den Zug zurück
  await expect(A.page.getByTestId('table')).toHaveAttribute('data-turn', '0')
  await expect(A.page.getByTestId('table')).toHaveAttribute('data-turn', '1', { timeout: 30_000 })
  // Bot hat eingetragen: seine Spalte hat jetzt einen Wert
  await playTurn(A.page, 1)
  expect(A.errors).toEqual([])
})
