import { expect, test } from '@playwright/test'
import { phone, login, tester } from './helpers'

const shot = async (p: import('@playwright/test').Page, n: string) => { if (process.env.SHOT) { await p.waitForTimeout(700); await p.screenshot({ path: `${process.env.SHOT}/${n}.png` }) } }

test('Kumpels: anfragen, annehmen, online sehen, mit einem Tipp herausfordern', async ({ browser }) => {
  const [A, B] = [await phone(browser), await phone(browser)]
  const [nA, nB] = [tester(), tester()]
  await login(A.page, nA); await login(B.page, nB)
  await A.page.getByTestId('friends-open').click()
  await A.page.getByTestId('friend-search').fill(nB)
  await A.page.getByTestId(`add-${nB}`).click()
  await expect(A.page.getByText('Wartet auf Antwort')).toBeVisible()
  await expect(B.page.getByTestId('friend-asks')).toBeVisible({ timeout: 25_000 }) // live, ohne Neuladen
  await B.page.getByTestId('friends-open').click()
  await shot(B.page, 'anfrage')
  await B.page.getByTestId(`accept-${nA}`).click()
  await expect(B.page.getByTestId(`mate-${nA}`)).toContainText('online')
  await A.page.getByTestId('sheet-close').click()
  await expect(A.page.getByTestId(`friend-${nB}`)).toBeVisible({ timeout: 25_000 })
  await expect(A.page.getByTestId('friends-bar')).toContainText('1 online')
  // Tipp auf den Kumpel → Spiel → er ist schon ausgewählt
  await A.page.getByTestId(`friend-${nB}`).click()
  await A.page.getByTestId('pick-kniffel').click()
  await A.page.getByTestId('duelmode-duel').click()
  await expect(A.page.getByTestId('challenge-go')).toContainText(`Los gegen ${nB}`)
  await A.page.getByTestId('challenge-go').click()
  await expect(A.page.getByTestId('table')).toBeVisible()
  // Laufendes Spiel steht bei B ganz oben, Kumpels ganz unten
  await B.page.getByTestId('sheet-close').click()
  const run = B.page.getByTestId('running')
  await expect(run).toContainText(`Live vs ${nA}`)
  expect((await run.boundingBox())!.y).toBeLessThan((await B.page.getByTestId('saal-kniffel').boundingBox())!.y)
  expect((await B.page.getByTestId('friends-bar').boundingBox())!.y).toBeGreaterThan((await B.page.getByTestId('saal-slf').boundingBox())!.y)
  await B.page.evaluate(() => window.scrollTo(0, 0))
  await shot(B.page, 'start')
  // A legt das Handy weg → offline
  await A.page.close()
  await expect(B.page.getByTestId(`friend-${nA}`)).toHaveAttribute('aria-label', /vor 1 Min/, { timeout: 110_000 })
  // Entfernen
  await B.page.getByTestId('friends-open').click()
  await B.page.getByTestId(`more-${nA}`).click()
  await B.page.getByTestId(`remove-${nA}`).click()
  await expect(B.page.getByTestId(`mate-${nA}`)).toHaveCount(0)
  expect([...A.errors, ...B.errors]).toEqual([])
})

test('Push: anschalten, Nachricht anzeigen, Antippen öffnet das Spiel, ausschalten', async ({ browser }) => {
  const A = await phone(browser)
  await A.ctx.grantPermissions(['notifications'], { origin: 'http://localhost:4173' })
  // Im Test gibt es keinen echten Push-Dienst: Adresse erfunden, Schlüssel gültig
  await A.ctx.addInitScript(() => {
    const w = window as unknown as { __sub: unknown }
    // Chromium ohne Fenster meldet immer „denied“
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' })
    Notification.requestPermission = async () => 'granted'
    PushManager.prototype.subscribe = async function () {
      const k = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
      const b = (x: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(x as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
      const p256dh = b(await crypto.subtle.exportKey('raw', k.publicKey))
      const endpoint = `https://fcm.googleapis.com/fcm/send/e2e-${crypto.randomUUID()}`
      w.__sub = { endpoint, toJSON: () => ({ endpoint, keys: { p256dh, auth: b(crypto.getRandomValues(new Uint8Array(16))) } }), unsubscribe: async () => { w.__sub = null; return true } }
      return w.__sub as PushSubscription
    }
    PushManager.prototype.getSubscription = async () => (w.__sub ?? null) as PushSubscription | null
  })
  await login(A.page, tester())
  await shot(A.page, 'pushkarte')
  await A.page.getByTestId('push-on').click()
  await expect(A.page.getByText('ich sag dir Bescheid')).toBeVisible()
  await expect(A.page.getByTestId('push-card')).toHaveCount(0)
  await A.page.getByTestId('nav-Profil').click()
  await shot(A.page, 'profil')
  await A.page.getByTestId('push-test').click()
  await expect(A.page.getByText('Unterwegs')).toBeVisible()

  // Nachricht direkt in den Service Worker geben
  const sw = A.ctx.serviceWorkers()[0] ?? await A.ctx.waitForEvent('serviceworker')
  const shown = await sw.evaluate(async () => {
    const s = self as unknown as { registration: { showNotification: unknown }; dispatchEvent: (e: Event) => void }
    const G = globalThis as unknown as Record<string, new (t: string, o?: object) => Event>
    // Anzeigen verweigert Chromium ohne Fenster – abfangen und den Klick mit denselben Daten nachstellen
    let got: { title: string; body: string; tag: string; data: unknown } | null = null
    s.registration.showNotification = async (title: string, o: { body: string; tag: string; data: unknown }) => { got = { title, ...o } }
    s.dispatchEvent(new G.PushEvent('push', { data: JSON.stringify({ title: '🎲 Du bist dran!', body: 'Kniffel gegen Paul', url: '/stats', tag: 'game-1' }) }))
    const n = got as unknown as { title: string; body: string; tag: string; data: unknown }
    s.dispatchEvent(Object.assign(new G.ExtendableEvent('notificationclick'), { notification: { close() {}, data: n.data } }))
    return { title: n.title, body: n.body, tag: n.tag }
  })
  expect(shown).toEqual({ title: '🎲 Du bist dran!', body: 'Kniffel gegen Paul', tag: 'game-1' })
  await expect(A.page).toHaveURL(/#\/stats/)

  await A.page.getByTestId('nav-Profil').click()
  await A.page.getByTestId('push-settings').getByRole('button').first().click()
  await expect(A.page.getByTestId('push-test')).toHaveCount(0)
  expect(A.errors).toEqual([])
})

