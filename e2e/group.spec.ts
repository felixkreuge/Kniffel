import { expect, test } from '@playwright/test'
import { phone, playTurn, register, uniq } from './helpers'

test('Fenster lassen sich per ✕ und Wischen schließen', async ({ browser }) => {
  const A = await phone(browser)
  await register(A.page, uniq('e2eF'))
  await A.page.getByTestId('code-btn').click()
  await expect(A.page.getByRole('dialog')).toBeVisible()
  await A.page.getByTestId('sheet-close').click()
  await expect(A.page.getByRole('dialog')).toBeHidden()
  await A.page.getByTestId('challenge-btn').click()
  // Echte Touch-Geste (wie Finger auf dem Handy)
  await expect(A.page.getByRole('dialog')).toBeVisible()
  await A.page.waitForTimeout(500)
  const h = (await A.page.getByTestId('sheet-handle').boundingBox())!
  const cdp = await A.ctx.newCDPSession(A.page)
  const x = h.x + h.width / 2, y0 = h.y + 12
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] })
  for (let i = 1; i <= 8; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + i * 30 }] })
    await A.page.waitForTimeout(16)
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(A.page.getByRole('dialog')).toBeHidden()
  // Deluxe-Gewinntabelle (langes Fenster) ebenfalls
  await A.page.goto('/#/casino/deluxe')
  await A.page.getByText('Gewinntabelle & Linien').click()
  await expect(A.page.getByRole('dialog')).toBeVisible()
  await A.page.getByTestId('sheet-close').click()
  await expect(A.page.getByRole('dialog')).toBeHidden()
  await A.page.getByTestId('spin').click() // App bleibt bedienbar
  expect(A.errors).toEqual([])
})

test('Dreierrunde per Code: Warteraum, Start, reihum, Aufgeben', async ({ browser }) => {
  test.setTimeout(300_000)
  const [A, B, C] = [await phone(browser), await phone(browser), await phone(browser)]
  const names = [uniq('e2eG'), uniq('e2eH'), uniq('e2eI')]
  await register(A.page, names[0]); await register(B.page, names[1]); await register(C.page, names[2])

  await A.page.getByTestId('code-btn').click()
  await A.page.getByTestId('pick-kniffel').click()
  await A.page.getByTestId('duelmode-duel').click()
  await A.page.getByTestId('players-4').click()
  await A.page.getByTestId('create-duel').click()
  const code = (await A.page.getByTestId('game-code').textContent())!.trim()
  await expect(A.page.getByTestId('start-game')).toBeDisabled()
  for (const P of [B, C]) {
    await P.page.getByTestId('code-input').fill(code)
    await P.page.getByTestId('join-btn').click()
    await expect(P.page.getByTestId('lobby')).toBeVisible()
  }
  await expect(A.page.getByTestId('lobby')).toContainText(names[2])
  if (process.env.SHOTS) await A.page.screenshot({ path: `${process.env.SHOTS}/g1-lobby.png` })
  await A.page.getByTestId('start-game').click()
  for (const P of [A, B, C]) await expect(P.page.getByTestId('table')).toBeVisible({ timeout: 20_000 })

  // Eine volle Runde: jeder ist genau einmal dran
  const seen = new Set<string>()
  for (let t = 0; t < 3; t++) {
    let mover = -1
    await expect.poll(async () => {
      for (let i = 0; i < 3; i++) if ((await [A, B, C][i].page.getByTestId('table').getAttribute('data-turn')) === '1') { mover = i; return true }
      return false
    }, { timeout: 20_000 }).toBe(true)
    expect(seen.has(names[mover])).toBe(false)
    seen.add(names[mover])
    await playTurn([A, B, C][mover].page, 1)
  }
  expect(seen.size).toBe(3)
  if (process.env.SHOTS) { await A.page.waitForTimeout(800); await A.page.screenshot({ path: `${process.env.SHOTS}/g2-table.png` }) }

  // C gibt auf → A und B spielen weiter; dann gibt B auf → A gewinnt
  await C.page.getByTestId('menu').click()
  await C.page.getByTestId('forfeit').click()
  await expect(C.page.getByText('Mehr Modi')).toBeVisible()
  await expect(A.page.getByTestId('result-title')).toBeHidden()
  await B.page.getByTestId('menu').click()
  await B.page.getByTestId('forfeit').click()
  await expect(A.page.getByTestId('result-title')).toHaveText(/SIEG/, { timeout: 20_000 })
  expect([...A.errors, ...B.errors, ...C.errors]).toEqual([])
})

test('Chat: Nachricht ploppt beim anderen auf und verschwindet wieder', async ({ browser }) => {
  const A = await phone(browser)
  const B = await phone(browser)
  const nameA = uniq('e2eJ'); const nameB = uniq('e2eK')
  await register(A.page, nameA); await register(B.page, nameB)
  await A.page.getByTestId('challenge-btn').click()
  await A.page.getByTestId('pick-kniffel').click()
  await A.page.getByTestId('duelmode-duel').click()
  await A.page.getByTestId('search-user').fill(nameB.slice(0, 6))
  await A.page.getByTestId(`challenge-${nameB}`).click()
  await A.page.getByTestId('challenge-go').click()
  await B.page.getByText(`Live vs ${nameA}`).click()
  await expect(B.page.getByTestId('table')).toBeVisible()
  await B.page.waitForTimeout(1500) // Live-Kanal steht
  await A.page.getByLabel('Reaktion senden').click()
  await A.page.getByTestId('chat-input').fill('Na warte, Digga!')
  await A.page.getByTestId('chat-send').click()
  await expect(B.page.getByTestId('chat-bubbles')).toContainText('Na warte, Digga!')
  await expect(B.page.getByTestId('chat-bubbles')).toContainText(nameA)
  await expect(A.page.getByTestId('chat-bubbles')).toContainText('Na warte, Digga!')
  // Schnellnachricht von B zurück
  await B.page.getByLabel('Reaktion senden').click()
  await B.page.getByText('GG 🤝').click()
  await expect(A.page.getByTestId('chat-bubbles')).toContainText('GG 🤝')
  if (process.env.SHOTS) await A.page.screenshot({ path: `${process.env.SHOTS}/chat.png` })
  // Flüchtig: nach ein paar Sekunden weg, auch nach Reload nicht mehr da
  await expect(B.page.getByTestId('chat-bubbles')).not.toContainText('Na warte', { timeout: 8000 })
  await B.page.reload()
  await expect(B.page.getByTestId('table')).toBeVisible()
  await expect(B.page.getByTestId('chat-bubbles')).toBeEmpty()
  expect([...A.errors, ...B.errors]).toEqual([])
})
