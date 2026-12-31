import { expect, test } from '@playwright/test'
import { Page } from '@playwright/test'
import { phone, playTurn, login, tester } from './helpers'

/** Nach jedem Eintrag bleibt der Zettel etwa 1 Sekunde stehen */
const strike = async (p: Page, c: string) => { await p.getByTestId(`z-${c}`).dblclick(); await p.getByTestId('z-strike-yes').click() }
/** Feste Punktzahl: ein Tipp, dann warten bis der Eintrag steht und der Nächste dran ist */
const fixed = async (p: Page, c: string) => { await p.getByTestId(`z-${c}`).click(); await expect(p.getByTestId(`z-${c}`)).toHaveAttribute('data-flash', '1'); await ready(p) }
const ready = (p: Page) => expect(p.getByTestId('zettel')).toHaveAttribute('data-locked', '0')

test('Zettel: feste Punkte mit einem Tipp, Rest mit zwei, Stand übersteht Neuladen', async ({ browser }) => {
  const A = await phone(browser)
  await login(A.page, tester())
  await A.page.getByTestId('nav-Zettel').click()
  // Gast erst ohne Namen dazu, dann umbenennen; zweiter Name nur getippt, ohne „+ Gast“
  await A.page.getByTestId('zettel-add-guest').click()
  await A.page.getByTestId('zettel-guest-name').fill('Oma')
  await A.page.getByTestId('zettel-guest').fill('Opa')
  await A.page.getByTestId('zettel-start').click()
  await expect(A.page.getByTestId('z-player-1')).toContainText('Oma')
  await expect(A.page.getByTestId('z-player-2')).toContainText('Opa')
  await A.page.getByTestId('z-fullHouse').click() // fest: sofort drin, nach 1 Sekunde ist Oma dran
  await expect(A.page.getByTestId('z-fullHouse')).toHaveAttribute('data-flash', '1')
  await expect(A.page.getByTestId('z-player-0')).toHaveAttribute('aria-pressed', 'true')
  await A.page.getByTestId('z-chance').click() // gesperrt
  await expect(A.page.getByTestId('z-values')).toHaveCount(0)
  await expect(A.page.getByTestId('z-player-0')).toContainText('25')
  await expect(A.page.getByTestId('z-player-1')).toHaveAttribute('aria-pressed', 'true')
  await A.page.getByTestId('z-sixes').click()
  await A.page.getByTestId('z-val-18').click()
  await expect(A.page.getByTestId('z-player-1')).toContainText('18')
  await ready(A.page)
  await A.page.getByTestId('z-undo').click()
  await expect(A.page.getByTestId('z-player-1')).toContainText('0')
  await A.page.reload()
  await expect(A.page.getByTestId('z-player-0')).toContainText('25')
  expect(A.errors).toEqual([])
})

test('Herausfordern und Code: jedes Spiel wählbar, 6er gegen Bot startet mit 6 Würfeln', async ({ browser }) => {
  const A = await phone(browser)
  await login(A.page, tester())
  await A.page.getByTestId('challenge-btn').click()
  for (const g of ['kniffel', 'ships', 'schocken', 'maumau', 'slf', 'zettel']) await expect(A.page.getByTestId(`pick-${g}`)).toBeVisible()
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
  // Namen und neue Punkte stehen auf den Feldern, Tabelle zeigt beide; Feld dort antippen wählt es aus
  await expect(A.page.getByTestId('table')).toHaveAttribute('data-busy', '0')
  for (const n of ['10 oder weniger', '33 oder mehr', 'Autobahn']) await expect(A.page.getByTestId('table')).toContainText(n)
  await A.page.getByTestId('game-table').click()
  await expect(A.page.getByTestId('t-player-1')).toContainText('Kalle')
  await A.page.getByTestId('t-chance-1').click() // Feld vom Gegner: nichts passiert
  await A.page.getByTestId('t-chance-0').click()
  await expect(A.page.getByTestId('confirm-score')).toContainText('Chance')
  await A.page.getByTestId('confirm-score').click()
  await expect(A.page.getByTestId('open-count')).toContainText('21 offen')
  expect(A.errors).toEqual([])
})

test('6er-Kniffel online: Herausfordern, würfeln, eintragen', async ({ browser }) => {
  const [A, B] = [await phone(browser), await phone(browser)]
  const [nA, nB] = [tester(), tester()]
  await login(A.page, nA); await login(B.page, nB)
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
  await expect(A.page.getByText('Runde 2/22')).toBeVisible()
  expect([...A.errors, ...B.errors]).toEqual([])
})

test('Zettel mit Account: abschicken, Mitspieler bestätigt, zählt in der Statistik', async ({ browser }) => {
  const [A, B] = [await phone(browser), await phone(browser)]
  const [nA, nB] = [tester(), tester()]
  await login(A.page, nA); await login(B.page, nB)
  await A.page.getByTestId('nav-Zettel').click()
  await A.page.getByTestId('zettel-search').fill(nB)
  await A.page.getByTestId(`zettel-pick-${nB}`).click()
  await A.page.getByTestId('zettel-guest').fill('Oma')
  await A.page.getByTestId('zettel-add-guest').click()
  await A.page.getByTestId('zettel-start').click()
  await fixed(A.page, 'largeStraight') // A führt mit 40
  const cats = ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes', 'threeKind', 'fourKind', 'fullHouse', 'smallStraight', 'largeStraight', 'kniffel', 'chance']
  for (const [i, open] of [cats.filter((c) => c !== 'largeStraight'), cats, cats].entries()) {
    for (const c of open) {
      await A.page.getByTestId(`z-player-${i}`).click()
      await strike(A.page, c)
      await ready(A.page)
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

test('6er-Zettel: neue Felder, Tastenfeld, Filter, Tabelle, mehrere Zettel', async ({ browser }) => {
  const A = await phone(browser)
  const p = A.page
  await login(p, tester())
  await p.getByTestId('nav-Profil').click()
  for (const q of ['upper', 'lower']) await expect(p.getByTestId(`zettel-input-${q}-buttons`)).toHaveAttribute('aria-pressed', 'true')
  await p.getByTestId('zettel-input-lower-keypad').click()
  await p.reload()
  await expect(p.getByTestId('zettel-input-lower-keypad')).toHaveAttribute('aria-pressed', 'true')
  await expect(p.getByTestId('zettel-input-upper-buttons')).toHaveAttribute('aria-pressed', 'true')
  await p.getByTestId('nav-Spielen').click()
  await p.getByTestId('mode-zettel').click()
  await p.getByTestId('zettel-six').click()
  await p.getByTestId('zettel-guest').fill('Oma')
  await p.getByTestId('zettel-add-guest').click()
  await p.getByTestId('zettel-name').fill('Stammtisch')
  await p.getByTestId('zettel-start').click()
  await expect(p.getByTestId('z-onePair')).toHaveCount(0)
  await expect(p.getByTestId('z-fullStraight')).toContainText('Autobahn')
  // Tastenfeld nimmt nur gültige Werte
  await p.getByTestId('z-threeKind').click()
  for (const d of '37') await p.getByTestId(`z-key-${d}`).click()
  await expect(p.getByTestId('z-key-ok')).toBeDisabled()
  await p.getByTestId('z-key-back').click(); await p.getByTestId('z-key-back').click()
  for (const d of '17') await p.getByTestId(`z-key-${d}`).click()
  await p.getByTestId('z-key-ok').click()
  await expect(p.getByTestId('z-player-0')).toContainText('17')
  await expect(p.getByTestId('z-player-0')).toHaveAttribute('aria-pressed', 'true')
  await expect(p.getByTestId('z-player-1')).toHaveAttribute('aria-pressed', 'true')
  // Streichen: kein Knopf mehr, Doppeltippen fragt nach, Abbrechen ändert nichts
  await expect(p.getByTestId('z-strike')).toHaveCount(0)
  await expect(p.getByTestId('z-undo')).toBeVisible()
  await p.getByTestId('z-villa').dblclick()
  await expect(p.getByRole('dialog')).toContainText('Zwei Drillinge wirklich streichen?')
  await p.getByTestId('z-strike-no').click()
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await expect(p.getByTestId('z-villa')).toHaveAttribute('data-state', 'open')
  await expect(p.getByTestId('z-player-1')).toHaveAttribute('aria-pressed', 'true')
  await strike(p, 'villa')
  await expect(p.getByTestId('z-villa')).toHaveAttribute('data-flash', '1')
  await ready(p)
  await expect(p.getByTestId('z-player-0')).toHaveAttribute('aria-pressed', 'true')
  // Doppeltippen auf ein ausgefülltes Feld öffnet nur die Korrektur
  await p.getByTestId('z-threeKind').dblclick()
  await expect(p.getByTestId('z-clear')).toBeVisible()
  await expect(p.getByTestId('z-strike-yes')).toHaveCount(0)
  await p.getByTestId('sheet-close').click()
  await expect(p.getByTestId('z-under10')).toContainText('10 oder weniger')
  await expect(p.getByTestId('z-threeKind')).toHaveAttribute('data-state', 'filled')
  // Balken sitzt direkt unter den Sechsern und vor dem unteren Teil
  const y = async (t: string) => (await p.getByTestId(t).boundingBox())!.y
  expect(await y('z-bonus')).toBeGreaterThan(await y('z-sixes'))
  expect(await y('z-bonus')).toBeLessThan(await y('z-twoPairs'))
  // Filter, Bonus immer da
  await p.getByTestId('z-filter-open').click()
  await expect(p.getByTestId('z-threeKind')).toHaveCount(0)
  await expect(p.getByTestId('z-bonus')).toBeVisible()
  await expect(p.getByTestId('z-filter-done')).toHaveCount(0)
  await p.getByTestId('z-filter-all').click()
  await p.getByTestId('z-table').click()
  await expect(p.getByTestId('t-row-villa').locator('[data-state=struck]')).toHaveCount(1)
  for (const f of ['open', 'all']) { await p.getByTestId(`z-filter-${f}`).click(); await expect(p.getByTestId('t-bonus')).toBeVisible() }
  // Der Filter gilt für jedes Feld einzeln: bisher nur Dreierpasch (Spieler 1) und Zwei Drillinge gestrichen (Oma)
  const states = (c: string) => Promise.all([0, 1].map((i) => p.getByTestId(`t-${c}-${i}`).getAttribute('data-state')))
  await p.getByTestId('z-filter-open').click()
  expect([await states('threeKind'), await states('villa'), await states('chance')]).toEqual([['hidden', 'open'], ['open', 'hidden'], ['open', 'open']])
  await p.getByTestId('z-filter-all').click()
  await expect(p.locator('[data-testid^="t-row-"]')).toHaveCount(22)
  // In der Tabelle eintragen: Straßen 30/40/50, Full House 25, 6er-Kniffel 75, für beide Spieler
  let sum = 17
  for (const [c, v] of [['smallStraight', 30], ['largeStraight', 40], ['fullStraight', 50], ['fullHouse', 25], ['kniffel', 75]] as const) {
    await p.getByTestId(`t-${c}-0`).click()
    await expect(p.getByTestId(`t-${c}-0`)).toHaveText(String(v))
    await expect(p.getByTestId('t-player-0')).toContainText(String(sum += v))
    await ready(p)
  }
  await p.getByTestId('t-chance-1').click()
  for (const d of '22') await p.getByTestId(`z-key-${d}`).click()
  await p.getByTestId('z-key-ok').click()
  await expect(p.getByTestId('t-chance-1')).toHaveText('22')
  await ready(p)
  // Lange drücken fragt genauso nach; Loslassen darf im Fenster nichts auslösen
  const cdp = await p.context().newCDPSession(p)
  const hold = async (t: string, dy = 0) => {
    await p.getByTestId(t).scrollIntoViewIfNeeded()
    const b = (await p.getByTestId(t).boundingBox())!; const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
    if (dy) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x, y: at.y + dy }] })
    await p.waitForTimeout(700)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await p.waitForTimeout(400)
  }
  // Scrollen ist kein Halten
  await hold('t-over33-1', -40)
  await expect(p.getByTestId('z-strike-yes')).toHaveCount(0)
  // Auch in der Einzelansicht
  await p.getByTestId('z-table').click()
  await hold('z-over33')
  await expect(p.getByRole('dialog')).toContainText('wirklich streichen?')
  await p.getByTestId('z-strike-no').click()
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await p.getByTestId('z-table').click()
  await hold('t-over33-1')
  await expect(p.getByTestId('t-over33-1')).toHaveAttribute('data-state', 'open')
  await p.getByTestId('z-strike-yes').click()
  await expect(p.getByTestId('t-over33-1')).toHaveAttribute('data-state', 'struck')
  await ready(p)
  // Gast mitten im Spiel umbenennen
  await p.getByTestId('z-menu').click()
  await p.getByTestId('z-guest-name').fill('Erna'); await p.getByTestId('z-guest-name').press('Enter')
  await p.getByTestId('sheet-close').click()
  await expect(p.getByTestId('t-player-1')).toContainText('Erna')
  await p.reload()
  await expect(p.getByTestId('t-chance-1')).toHaveText('22') // Ansicht und Stand gemerkt
  await p.getByTestId('z-table').click()
  // Zweiter Zettel, hin und her
  await p.getByTestId('z-switch').click()
  await p.getByTestId('zettel-new').click()
  await p.getByTestId('zettel-start').click()
  await p.getByTestId('z-fullHouse').click()
  await p.getByTestId('z-switch').click()
  await expect(p.getByTestId('zettel-card')).toHaveCount(2)
  await p.getByTestId('zettel-card').filter({ hasText: 'Stammtisch' }).click()
  await expect(p.getByTestId('z-player-0')).toContainText('237')
  await p.reload()
  await p.getByTestId('z-switch').click()
  await p.getByTestId('zettel-card').filter({ hasText: 'Nur du' }).click()
  await expect(p.getByTestId('z-player-0')).toContainText('25')
  expect(A.errors).toEqual([])
})

test('Geteilter Zettel: beide sehen denselben Stand, offline geht nichts verloren', async ({ browser }) => {
  const [A, B] = [await phone(browser), await phone(browser)]
  const [nA, nB] = [tester(), tester()]
  await login(A.page, nA); await login(B.page, nB)
  await A.page.getByTestId('challenge-btn').click()
  await A.page.getByTestId('pick-zettel').click()
  await A.page.getByTestId('zettel-search').fill(nB)
  await A.page.getByTestId(`zettel-pick-${nB}`).click()
  await A.page.getByTestId('zettel-guest').fill('Oma')
  await A.page.getByTestId('zettel-add-guest').click()
  await A.page.getByTestId('zettel-start').click()
  await expect(A.page.getByTestId('z-sync')).toContainText('geteilt')
  await B.page.getByTestId('zettel-card').click({ timeout: 25_000 })
  await A.page.getByTestId('z-fullHouse').click()
  await expect(B.page.getByTestId('z-player-0')).toContainText('25')
  await expect(B.page.getByTestId('z-player-1')).toHaveAttribute('aria-pressed', 'true')
  await ready(B.page)
  await B.page.getByTestId('z-kniffel').click()
  await expect(A.page.getByTestId('z-player-1')).toContainText('50')
  await A.page.getByTestId('z-menu').click()
  await A.page.getByTestId('z-guest-name').fill('Erna'); await A.page.getByTestId('z-guest-name').press('Enter')
  await A.page.getByTestId('sheet-close').click()
  await expect(B.page.getByTestId('z-player-2')).toContainText('Erna')
  // Funkloch: A trägt offline für Oma ein, B gleichzeitig etwas anderes
  await ready(A.page)
  await A.ctx.setOffline(true)
  await A.page.getByTestId('z-player-2').click()
  await A.page.getByTestId('z-smallStraight').click()
  await expect(A.page.getByTestId('z-sync')).toContainText('⏳')
  await ready(B.page)
  await B.page.getByTestId('z-player-0').click()
  await B.page.getByTestId('z-largeStraight').click()
  await expect(B.page.getByTestId('z-player-0')).toContainText('65')
  await A.ctx.setOffline(false)
  await expect(A.page.getByTestId('z-player-0')).toContainText('65', { timeout: 30_000 })
  await expect(B.page.getByTestId('z-player-2')).toContainText('30', { timeout: 30_000 })
  // Ersteller wirft weg: bei beiden weg
  await A.page.getByTestId('z-menu').click()
  await A.page.getByTestId('z-discard').click(); await A.page.getByTestId('z-discard').click()
  await expect(A.page.getByTestId('zettel-setup')).toBeVisible()
  await expect(B.page.getByTestId('zettel')).toHaveCount(0, { timeout: 25_000 })
  expect([...A.errors, ...B.errors]).toEqual([])
})

test('Laufender Zettel: Kumpel aus der Freundesliste übernimmt den Gast', async ({ browser }) => {
  const [A, B] = [await phone(browser), await phone(browser)]
  const [nA, nB] = [tester(), tester()]
  await login(A.page, nA); await login(B.page, nB)
  await A.page.getByTestId('friends-open').click()
  await A.page.getByTestId('friend-search').fill(nB)
  await A.page.getByTestId(`add-${nB}`).click()
  await expect(B.page.getByTestId('friend-asks')).toBeVisible({ timeout: 25_000 })
  await B.page.getByTestId('friends-open').click()
  await B.page.getByTestId(`accept-${nA}`).click()
  await expect(B.page.getByTestId(`mate-${nA}`)).toBeVisible()
  await A.page.getByTestId('sheet-close').click(); await B.page.getByTestId('sheet-close').click()
  await A.page.getByTestId('saal-zettel').click()
  await A.page.getByTestId('zettel-guest').fill('Gast')
  await A.page.getByTestId('zettel-add-guest').click()
  await A.page.getByTestId('zettel-start').click()
  // Schnell hintereinander getippt: der erste Eintrag zählt, der zweite Tipp verfällt
  await A.page.getByTestId('z-fullHouse').click(); await A.page.getByTestId('z-smallStraight').click()
  await expect(A.page.getByTestId('z-player-0')).toContainText('25'); await ready(A.page)
  await fixed(A.page, 'kniffel')
  await A.page.getByTestId('z-menu').click()
  await A.page.getByTestId(`z-invite-${nB}`).click()
  await A.page.getByTestId('z-invite-as-Gast').click()
  await expect(A.page.getByTestId('z-player-1')).toContainText(nB)
  await A.page.getByTestId('sheet-close').click()
  await B.page.getByTestId('zettel-card').click({ timeout: 25_000 })
  await expect(B.page.getByTestId('z-player-0')).toContainText('25')
  await expect(B.page.getByTestId('z-player-1')).toContainText('50')
  expect([...A.errors, ...B.errors]).toEqual([])
})

test('Alter 6er-Zettel: umrechnen auf die neuen Punkte, auch geteilt', async ({ browser }) => {
  const [A, B] = [await phone(browser), await phone(browser)]
  const [nA, nB] = [tester(), tester()]
  await login(A.page, nA); await login(B.page, nB)
  const id = crypto.randomUUID()
  const uid = (p: Page) => p.evaluate(() => JSON.parse(localStorage.getItem('kniffel-auth')!).user.id as string)
  const [a, b] = [await uid(A.page), await uid(B.page)]
  await A.page.evaluate(([id, a, b]) => localStorage.setItem('kniffel-zettel-liste', JSON.stringify([{
    id, rules: { variant: 'six', v: 2, extraBonus: false, joker: false }, startedAt: new Date().toISOString(), cur: 0, undo: [], shared: true, fresh: true, pending: [],
    players: [{ id: a, name: 'A', guest: false, bonus: 0, scores: { smallStraight: 15, fullHouse: 19, kniffel: 0 } }, { id: b, name: 'B', guest: false, bonus: 0, scores: {} }],
  }])), [id, a, b])
  await A.page.reload()
  await B.page.getByTestId('zettel-card').click({ timeout: 25_000 })
  await expect(B.page.getByTestId('z-player-0')).toContainText('34')
  await A.page.getByTestId('zettel-card').click()
  await A.page.getByTestId('z-upgrade').click()
  for (const P of [A, B]) {
    await expect(P.page.getByTestId('z-player-0')).toContainText('55', { timeout: 25_000 })
    await expect(P.page.getByTestId('z-upgrade')).toHaveCount(0)
  }
  expect([...A.errors, ...B.errors]).toEqual([])
})

test('Eingabe oben/unten getrennt, Punktestand geheim bis zum Schluss', async ({ browser }) => {
  const { page: p, errors } = await phone(browser)
  await login(p, tester())
  await p.evaluate(() => { const id = JSON.parse(localStorage.getItem('kniffel-auth')!).user.id
    const low = { threeKind: 17, fourKind: 0, fullHouse: 25, smallStraight: 30, largeStraight: 40, kniffel: 0 }
    const pl = (pid: string, name: string, x: object) => ({ id: pid, name, guest: pid !== id, bonus: 0, scores: { twos: 6, threes: 9, fours: 12, fives: 15, sixes: 18, ...low, ...x } })
    localStorage.setItem('kniffel-zettel-liste', JSON.stringify([{ id: crypto.randomUUID(), startedAt: '', undo: [], cur: 0, rules: { extraBonus: true, joker: true }, players: [pl(id, 'Ich', {}), pl('g1', 'Oma', { ones: 3, chance: 20 })] }])) })
  await p.reload()
  await expect(p.getByTestId('zettel-card')).toContainText('Oma 230')
  await p.getByTestId('zettel-card').click()
  // Mitten auf dem Zettel umstellen
  await p.getByTestId('z-menu').click()
  await p.getByTestId('zettel-input-lower-keypad').click()
  await p.getByTestId('secret-toggle').getByRole('button').click()
  await p.getByTestId('sheet-close').click()
  for (const i of [0, 1]) await expect(p.getByTestId(`z-player-${i}`)).toContainText('?')
  await expect(p.getByTestId('z-player-1')).not.toContainText('230')
  await p.getByTestId('z-table').click()
  await expect(p.getByTestId('t-player-1')).toContainText('?')
  await expect(p.getByTestId('z-table-view')).not.toContainText('👑')
  await p.getByTestId('z-table').click()
  // Oben Auswahl, unten Ziffern
  await p.getByTestId('z-ones').click()
  await expect(p.getByTestId('z-values')).toBeVisible()
  await expect(p.getByTestId('z-keypad')).toHaveCount(0)
  await p.getByTestId('z-val-2').click(); await ready(p)
  await p.reload()
  await expect(p.getByTestId('z-player-0')).toContainText('?') // bleibt gespeichert
  await p.getByTestId('z-chance').click()
  await expect(p.getByTestId('z-keypad')).toBeVisible()
  for (const d of '21') await p.getByTestId(`z-key-${d}`).click()
  await p.getByTestId('z-key-ok').click()
  // Alle fertig: jetzt wird aufgelöst
  await expect(p.getByTestId('z-final')).toContainText('Oma gewinnt')
  await expect(p.getByTestId('z-final')).toContainText('230')
  // Normales Spiel: ebenfalls geheim, solo nicht
  await p.goto('/#/local/bot')
  await expect(p.getByTestId('game-total')).toHaveText('?')
  await expect(p.getByTestId('total-p1').or(p.locator('[data-testid^="total-"]').last())).toHaveText('?')
  expect(errors).toEqual([])
})
