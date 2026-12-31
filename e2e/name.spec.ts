import { expect, test } from '@playwright/test'
import { phone, login, tester } from './helpers'

test('Startseite aufgeräumt, Name im Profil änderbar', async ({ browser }) => {
  const A = await phone(browser); const p = A.page
  const name = tester(); const other = tester()
  await login(p, name)
  const shot = async (n: string) => { if (process.env.SHOT) { await p.waitForTimeout(700); await p.screenshot({ path: `${process.env.SHOT}/${n}.png`, fullPage: true }) } }
  for (const t of ['Beitreten', 'Zock gegen', 'Mehr Modi']) await expect(p.getByText(t)).toHaveCount(0)
  expect((await p.getByTestId('friends-bar').boundingBox())!.y).toBeGreaterThan((await p.getByTestId('saal-slf').boundingBox())!.y)
  await shot('home')
  await p.getByTestId('nav-Profil').click()
  await p.getByTestId('name-edit').click()
  await p.getByTestId('name-input').fill(other)
  await shot('name')
  await p.getByTestId('name-save').click()
  await expect(p.getByText('Der Name ist schon vergeben')).toBeVisible()
  await p.getByTestId('name-input').fill(`${name} Müller`)
  await p.getByTestId('name-save').click()
  await expect(p.getByTestId('my-name')).toHaveText(`${name} Müller`)
  await p.reload()
  await expect(p.getByTestId('my-name')).toHaveText(`${name} Müller`)
  await shot('profil')
  await login(p, name) // setzt den Namen zurück
  expect(A.errors).toEqual([])
})
