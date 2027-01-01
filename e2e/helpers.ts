import { readFileSync } from 'node:fs'
import { Browser, Page, expect, test } from '@playwright/test'

const cfg = readFileSync('src/config.ts', 'utf8')
const API = cfg.match(/'(https:[^']+supabase\.co)'/)![1]
const KEY = cfg.match(/'(sb_publishable_[^']+)'/)![1]
const DOMAIN = cfg.match(/USER_DOMAIN = '([^']+)'/)![1]

// Getestet wird gegen die echte Datenbank, und zwar IMMER nur mit diesen drei Accounts. Nie neue anlegen.
const ACCOUNTS = ['e2eTest1', 'e2eTest2', 'e2eTest3'] as const
let used = { test: '', n: 0 }
/** Nächster fester Testaccount in diesem Test (höchstens drei) */
export function tester(): string {
  const id = `${test.info().testId}-${test.info().retry}-${test.info().repeatEachIndex}`
  if (used.test !== id) used = { test: id, n: 0 }
  if (used.n >= ACCOUNTS.length) throw new Error('Es gibt nur drei Testaccounts')
  return ACCOUNTS[used.n++]
}

export async function phone(browser: Browser, opts: { rules?: boolean } = {}) {
  const ctx = await browser.newContext({ ...(await import('@playwright/test')).devices['iPhone 13'], baseURL: 'http://localhost:4173' })
  // Regeln-Sheet öffnet sich beim ersten Spiel automatisch – in Tests standardmäßig schon „gesehen“
  if (!opts.rules) await ctx.addInitScript(() => { for (const g of ['ships', 'schocken', 'maumau', 'slf', 'poker']) localStorage.setItem(`saal-rules-${g}`, '1') })
  const page = await ctx.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  return { ctx, page, errors }
}

/** Testaccount auf Anfang setzen (Migration 0023) und einloggen */
export async function login(page: Page, name: string, pw = 'geheim1') {
  if (!(ACCOUNTS as readonly string[]).includes(name)) throw new Error(`${name} ist kein Testaccount`)
  await page.goto('/#/login')
  const real = await page.evaluate(async ({ api, key, email, pw, name }) => {
    const post = async (path: string, body: object, token = key) => {
      const r = await fetch(`${api}${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${token}` } })
      if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`)
      return r.json()
    }
    const session = await post('/auth/v1/token?grant_type=password', { email, password: pw })
    const real = await post('/rest/v1/rpc/test_reset', {}, session.access_token) as number
    await post('/rest/v1/rpc/set_display_name', { p_name: name }, session.access_token)
    localStorage.setItem('kniffel-auth', JSON.stringify(session))
    return real
  }, { api: API, key: KEY, email: `${name.toLowerCase()}@${DOMAIN}`, pw, name })
  if (real > 2) throw new Error(`Gerade sind ${real} echte Leute in der App. Tests erst später, sonst wird es für sie langsam.`)
  await page.reload()
  await expect(page.getByTestId('level-card')).toContainText(name)
}

/** Ein Zug: würfeln (1–3×, mit Halten), dann erstes freies Feld eintragen. */
export async function playTurn(page: Page, rolls: number) {
  const table = page.getByTestId('table')
  await expect(table).toHaveAttribute('data-turn', '1', { timeout: 20_000 })
  await expect(table).toHaveAttribute('data-rollno', '0')
  for (let r = 0; r < rolls; r++) {
    await expect(table).toHaveAttribute('data-busy', '0')
    await page.getByTestId('roll').click()
    await expect(table).toHaveAttribute('data-rollno', String(r + 1), { timeout: 15_000 })
    await expect(table).toHaveAttribute('data-busy', '0', { timeout: 15_000 })
    if (r === 0 && rolls > 1) await page.getByTestId('dice').getByRole('button').first().click() // ersten Würfel halten
  }
  await page.locator('[data-testid^="cat-"]').first().click()
  await page.getByTestId('confirm-score').click()
  // Zug abgeschlossen: Wurfzähler wieder 0 und nichts mehr unterwegs
  await expect(table).toHaveAttribute('data-rollno', '0', { timeout: 15_000 })
  await expect(table).toHaveAttribute('data-busy', '0', { timeout: 15_000 })
}

/** Schiffe versenken: nächstes sinnvolles Feld (Treffer verfolgen, sonst Schachbrett), damit Partien kurz bleiben */
export const pickShot = (p: Page) => p.evaluate(() => {
  const g = (c: number) => document.querySelector<HTMLElement>(`[data-testid=enemy-${c}]`)!
  const free: number[] = [], hot: number[] = []
  for (let c = 0; c < 100; c++) {
    if (g(c).dataset.shot || g(c).dataset.safe) continue
    const near = [c - 10, c + 10, c % 10 ? c - 1 : -1, c % 10 < 9 ? c + 1 : -1].some((z) => z >= 0 && z < 100 && g(z).dataset.shot === 'hit')
    ;(near ? hot : free).push(c)
  }
  const grid = free.filter((c) => (Math.floor(c / 10) + c) % 2)
  const from = hot.length ? hot : grid.length ? grid : free
  return from[Math.floor(Math.random() * from.length)]
})
