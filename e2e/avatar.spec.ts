import { expect, test } from '@playwright/test'
import { phone, login, tester } from './helpers'

test('Profilbild hochladen, bleibt, entfernen', async ({ browser }) => {
  const A = await phone(browser); const p = A.page
  await login(p, tester())
  await p.getByTestId('nav-Profil').click()
  await p.getByTestId('avatar-file').setInputFiles('public/icon-192.png')
  await p.getByTestId('avatar-save').click()
  await expect(p.getByTestId('avatar-edit').getByTestId('face')).toBeVisible()
  await p.reload()
  await expect(p.getByTestId('avatar-edit').getByTestId('face')).toBeVisible()
  await p.getByTestId('avatar-edit').click()
  await p.getByTestId('avatar-remove').click()
  await expect(p.getByTestId('face')).toHaveCount(0)
  expect(A.errors).toEqual([])
})
