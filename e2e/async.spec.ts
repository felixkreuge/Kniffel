import { expect, test } from '@playwright/test'
import { phone, playTurn, register, uniq } from './helpers'

test('Unabhängiges Duell: jeder spielt für sich, Auflösung am Ende', async ({ browser }) => {
  test.setTimeout(400_000)
  const A = await phone(browser)
  const B = await phone(browser)
  const nameA = uniq('e2eU')
  const nameB = uniq('e2eV')
  await register(A.page, nameA)
  await register(B.page, nameB)

  // A fordert B unabhängig heraus und spielt sofort alles durch
  await A.page.getByTestId('challenge-btn').click()
  await A.page.getByTestId('pick-kniffel').click()
  await A.page.getByTestId('duelmode-async').click()
  await A.page.getByTestId('search-user').fill(nameB.slice(0, 6))
  await A.page.getByTestId(`challenge-${nameB}`).click()
  await A.page.getByTestId('challenge-go').click()
  await expect(A.page.getByTestId('table')).toHaveAttribute('data-turn', '1')
  for (let i = 0; i < 13; i++) await playTurn(A.page, 1 + (i % 3))
  await expect(A.page.getByTestId('async-done')).toBeVisible()
  const totalA = Number(await A.page.getByTestId('async-done').locator('.text-gold').textContent())

  // B sieht das Spiel später auf der Startseite, A's Punkte sind verdeckt
  await B.page.reload()
  await expect(B.page.getByText(`Unabhängig vs ${nameA}`)).toBeVisible()
  await B.page.getByText(`Unabhängig vs ${nameA}`).click()
  await expect(B.page.getByTestId('table')).toHaveAttribute('data-turn', '1')
  await expect(B.page.getByText('🔒 13/13')).toBeVisible()
  for (let i = 0; i < 13; i++) await playTurn(B.page, 1 + ((i + 1) % 3))

  // Auflösung bei beiden
  await expect(B.page.getByTestId('result-title')).toBeVisible()
  await expect(A.page.getByTestId('result-title')).toBeVisible({ timeout: 20_000 })
  await expect(B.page.getByTestId('reward')).toContainText('COINS')
  await expect(B.page.getByText(String(totalA)).first()).toBeVisible()
  expect([...A.errors, ...B.errors]).toEqual([])
})

test('Live-Duell übersteht ein Funkloch', async ({ browser }) => {
  const A = await phone(browser)
  const B = await phone(browser)
  const nameA = uniq('e2eW')
  const nameB = uniq('e2eX')
  await register(A.page, nameA)
  await register(B.page, nameB)
  await A.page.getByTestId('challenge-btn').click()
  await A.page.getByTestId('pick-kniffel').click()
  await A.page.getByTestId('duelmode-duel').click()
  await A.page.getByTestId('search-user').fill(nameB.slice(0, 6))
  await A.page.getByTestId(`challenge-${nameB}`).click()
  await A.page.getByTestId('challenge-go').click()
  await B.page.getByText(`Live vs ${nameA}`).click()
  await expect(A.page.getByTestId('table')).toHaveAttribute('data-busy', '0')
  await expect(B.page.getByTestId('table')).toHaveAttribute('data-busy', '0')

  for (let round = 0; round < 2; round++) {
    const aTurn = (await A.page.getByTestId('table').getAttribute('data-turn')) === '1'
    const [P, Q] = aTurn ? [A, B] : [B, A]
    // Der Wartende verliert das Netz, während der andere spielt
    await Q.ctx.setOffline(true)
    await expect(Q.page.getByTestId('conn-bad')).toBeVisible()
    await playTurn(P.page, 2)
    await Q.page.waitForTimeout(2000)
    await Q.ctx.setOffline(false)
    // ...und ist danach automatisch wieder dran, ohne Reload
    await expect(Q.page.getByTestId('table')).toHaveAttribute('data-turn', '1', { timeout: 30_000 })
    await expect(Q.page.getByTestId('conn-bad')).toBeHidden({ timeout: 30_000 })
  }

  // Wer dran ist, verliert beim Würfeln das Netz: nichts hängt, danach geht's normal weiter
  const aTurn = (await A.page.getByTestId('table').getAttribute('data-turn')) === '1'
  const P = aTurn ? A : B
  await P.ctx.setOffline(true)
  await P.page.getByTestId('roll').click()
  await expect(P.page.getByTestId('table')).toHaveAttribute('data-busy', '0', { timeout: 20_000 })
  await expect(P.page.getByTestId('table')).toHaveAttribute('data-rollno', '0')
  await P.ctx.setOffline(false)
  await expect(P.page.getByTestId('conn-bad')).toBeHidden({ timeout: 30_000 })
  await playTurn(P.page, 1)
})
