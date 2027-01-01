import { describe, expect, it } from 'vitest'
import { Ctx, GameError, clone, newCtx } from './engine'
import { LOCAL_RULES } from '.'
import { randomFleet, validate } from './ships/rules'
import { schockenHand } from './schocken/rules'
import { mmPoints, playable } from './maumau/rules'
import { cleanCats, slfVotesNeeded, slfFirst, slfNorm, slfScore } from './slf/rules'
import type { SaalGame } from '../pages/match/types'
import vectors from './vectors-saal.json'

// kleiner deterministischer Zufall
function seeded(seed: number) { let s = seed; return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648 } }

function play(c: Ctx, game: SaalGame, fn: string, args: Record<string, unknown> = {}) {
  const r = LOCAL_RULES[game]
  const me = r.actor(c)!
  return r.rpc[fn](c, me, { p_id: 'local', ...args })
}

/** Ein Zug eines dummen, aber regelkonformen Spielers */
function autoMove(c: Ctx, game: SaalGame) {
  const st = c.m.state; const me = LOCAL_RULES[game].actor(c)!
  if (game === 'ships') {
    if (st.phase === 'place') return play(c, game, 'ships_place', { p_ships: randomFleet(c, !!c.m.settings.touch) })
    const shot = new Set((st.shots?.[me] ?? []).map((e: [number, string]) => e[0]))
    const cell = Array.from({ length: 100 }, (_, i) => i).find((i) => !shot.has(i))
    return play(c, game, 'ships_shoot', { p_cell: cell })
  }
  if (game === 'schocken') {
    const r = st.round
    if (r.rollNo === 0 || r.mustRoll) return play(c, game, 'schocken_roll', { p_held: null })
    if (c.rand() < 0.5) return play(c, game, 'schocken_stand')
    return play(c, game, 'schocken_roll', { p_held: r.dice.map((d: number) => d === 1) .map((h: boolean, i: number, a: boolean[]) => (a.every(Boolean) && i === 0 ? false : h)) })
  }
  if (game === 'maumau') {
    const hand: number[] = c.priv[me].hand
    const card = hand.find((x) => playable(st as never, c.m.settings, x))
    if (card !== undefined) return play(c, game, 'maumau_play', { p_card: card, p_wish: 0, p_mau: hand.length === 2 })
    return st.drew && st.pending7 === 0 ? play(c, game, 'maumau_pass') : play(c, game, 'maumau_draw')
  }
  if (st.phase === 'answer') return play(c, game, 'slf_save', { p_answers: Object.fromEntries((c.m.settings.cats as string[]).map((k) => [k, `${st.letter}${k}${c.rand() < 0.3 ? '' : me}`])), p_done: true })
  return play(c, game, 'slf_ready')
}

describe('Pass & Play: komplette Partien', () => {
  const cases: [SaalGame, string[], Record<string, unknown>][] = [
    ['ships', ['A', 'B'], {}], ['ships', ['A', 'B'], { salvo: true, touch: true }], ['ships', ['A', 'B'], { specials: true }],
    ['schocken', ['A', 'B', 'C'], {}], ['schocken', ['A', 'B'], { halves: 1 }],
    ['maumau', ['A', 'B', 'C'], {}], ['maumau', ['A', 'B'], { rounds: 'single' }],
    ['slf', ['A', 'B', 'C'], { rounds: 3 }],
  ]
  for (const [game, names, settings] of cases) {
    it(`${game} mit ${names.length} Spielern ${JSON.stringify(settings)} endet sauber`, () => {
      for (let seed = 1; seed <= 6; seed++) {
        const c = newCtx(game, names, settings, seeded(seed * 7919))
        LOCAL_RULES[game].init(c)
        let i = 0
        while (c.m.status === 'playing') {
          if (++i > 5000) throw new Error('endet nicht')
          autoMove(c, game)
        }
        expect(c.m.winners!.length).toBeGreaterThan(0)
        expect(LOCAL_RULES[game].actor(c)).toBeNull()
        if (game === 'maumau') {
          // Kartenerhaltung: nach Rundenende liegen weiter 32 Karten im Spiel
          const all = [...c.hidden.deck, ...(c.hidden.discard ?? []), c.m.state.top, ...c.players.flatMap((p) => c.priv[p.user_id].hand ?? [])]
          expect(new Set(all).size).toBe(32)
        }
        if (game === 'schocken') expect(Object.values(c.m.state.deckel as Record<string, number>).reduce((a, b) => a + b, 0) + c.m.state.pot).toBe(13)
      }
    })
  }
})

describe('Pass & Play: Regeln werden durchgesetzt', () => {
  it('Schiffe: ungültige Flotte, außer der Reihe, doppelt schießen', () => {
    const c = newCtx('ships', ['A', 'B'], {}, seeded(3)); LOCAL_RULES.ships.init(c)
    expect(() => play(c, 'ships', 'ships_place', { p_ships: [] })).toThrow(GameError)
    expect(() => validate([{ len: 5, x: 6, y: 0, dir: 'h' }, { len: 4, x: 0, y: 2, dir: 'h' }, { len: 3, x: 0, y: 4, dir: 'h' }, { len: 3, x: 0, y: 6, dir: 'h' }, { len: 2, x: 0, y: 8, dir: 'h' }], false)).toThrow('ragt')
    autoMove(c, 'ships'); autoMove(c, 'ships')
    const me = LOCAL_RULES.ships.actor(c)!; const other = c.players.find((p) => p.user_id !== me)!.user_id
    expect(() => LOCAL_RULES.ships.rpc.ships_shoot(c, other, { p_cell: 0 })).toThrow('nicht dran')
    const before = clone(c)
    play(c, 'ships', 'ships_shoot', { p_cell: 0 })
    if (LOCAL_RULES.ships.actor(c) === me) expect(() => play(c, 'ships', 'ships_shoot', { p_cell: 0 })).toThrow('schon')
    expect(before.m.state.shots?.[me]).toBeUndefined()
  })
  it('Mau-Mau: fremde Karte, Wunsch fehlt, erst ziehen dann passen', () => {
    const c = newCtx('maumau', ['A', 'B'], {}, seeded(5)); LOCAL_RULES.maumau.init(c)
    const me = LOCAL_RULES.maumau.actor(c)!
    const foreign = c.players.find((p) => p.user_id !== me)!.user_id
    expect(() => play(c, 'maumau', 'maumau_play', { p_card: c.priv[foreign].hand[0] })).toThrow('hast du nicht')
    expect(() => play(c, 'maumau', 'maumau_pass')).toThrow('Erst ziehen')
    const jack = [4, 12, 20, 28].find((j) => !c.priv[me].hand.includes(j) && j !== c.m.state.top)!
    c.priv[me].hand.push(jack)
    expect(() => play(c, 'maumau', 'maumau_play', { p_card: jack, p_wish: null })).toThrow('Farbe')
  })
  it('Schocken: erst würfeln, nicht dran', () => {
    const c = newCtx('schocken', ['A', 'B'], {}, seeded(9)); LOCAL_RULES.schocken.init(c)
    expect(() => play(c, 'schocken', 'schocken_stand')).toThrow('Erst würfeln')
    const other = c.players.find((p) => p.user_id !== c.m.turn)!.user_id
    expect(() => LOCAL_RULES.schocken.rpc.schocken_roll(c, other, {})).toThrow('nicht dran')
  })
  it('SLF: eigene Antwort nicht anzweifeln, doppelt fertig', () => {
    const c = newCtx('slf', ['A', 'B'], {}, seeded(11)); LOCAL_RULES.slf.init(c)
    LOCAL_RULES.slf.rpc.slf_save(c, 'p0', { p_answers: {}, p_done: true })
    expect(() => LOCAL_RULES.slf.rpc.slf_save(c, 'p0', { p_answers: {}, p_done: true })).toThrow('schon fertig')
    LOCAL_RULES.slf.rpc.slf_save(c, 'p1', { p_answers: {}, p_done: true })
    expect(c.m.state.phase).toBe('review')
    expect(() => LOCAL_RULES.slf.rpc.slf_vote(c, 'p0', { p_target: 'p0', p_cat: 'Stadt', p_bad: true })).toThrow('Eigene')
  })
})

describe('Saal-Vektoren (identisch zu SQL, geprüft in run.sh)', () => {
  it('Schocken-Wertung', () => { for (const v of vectors.schocken) expect(schockenHand(v.d)).toEqual(v.hand) })
  it('Mau-Mau-Punkte', () => { for (const v of vectors.mmPoints) expect(mmPoints(v.c)).toBe(v.p) })
  it('SLF Normalisierung', () => { for (const v of vectors.slfNorm) { expect(slfNorm(v.t)).toBe(v.norm); expect(slfFirst(v.t)).toBe(v.first) } })
  it('SLF Punkte', () => { for (const v of vectors.slfScore) expect(slfScore(v.cats, v.letter, v.reveal as Record<string, Record<string, string>>, v.votes as Record<string, Record<string, string[]>>, v.n)).toEqual(v.points) })
})

describe('Schiffe versenken: Extras (gleicher Ablauf wie supabase/tests/ships_test.sql)', () => {
  const f = [{ len: 5, x: 4, y: 0 }, { len: 4, x: 0, y: 2 }, { len: 3, x: 0, y: 4 }, { len: 3, x: 0, y: 6 }, { len: 2, x: 0, y: 8 }].map((s) => ({ ...s, dir: 'h' }))
  const setup = (specials: boolean) => {
    const c = newCtx('ships', ['A', 'B'], { specials }, seeded(5)); const R = LOCAL_RULES.ships
    R.init(c); R.rpc.ships_place(c, 'p0', { p_ships: f }); R.rpc.ships_place(c, 'p1', { p_ships: f }); c.m.turn = 'p0'
    return { c, sp: (u: string, p_kind: string, p_cell: number) => R.rpc.ships_special(c, u, { p_kind, p_cell }), shoot: (u: string, p_cell: number) => R.rpc.ships_shoot(c, u, { p_cell }) }
  }
  it('Aufklärer, Torpedo, Bombe', () => {
    const { c, sp, shoot } = setup(true)
    expect(() => sp('p1', 'bomb', 0)).toThrow('nicht dran')
    expect(sp('p0', 'radar', 11)).toEqual({ found: 3 })
    expect(c.m.turn).toBe('p0'); expect(c.m.state.scans.p0).toEqual([[11, 3]])
    expect(() => sp('p0', 'radar', 0)).toThrow('schon benutzt')
    expect(sp('p0', 'torpedo', 7)).toMatchObject({ cells: [0, 1, 2, 3, 4], result: 'hit' })
    expect(sp('p0', 'bomb', 91)).toMatchObject({ cells: [81, 90, 91, 92], hits: 1 })
    expect(shoot('p0', 80)).toMatchObject({ result: 'sunk', sunk: '2:0:8:h' })
    expect(shoot('p0', 99)).toMatchObject({ result: 'miss' })
    expect(c.m.turn).toBe('p1'); expect(c.m.state.last.n).toBe(5)
    expect(sp('p1', 'torpedo', 15).cells).toHaveLength(10); expect(c.m.turn).toBe('p0')
  })
  it('nur wenn eingeschaltet', () => { expect(() => setup(false).sp('p0', 'bomb', 0)).toThrow('Extras sind') })
})

describe('Schocken: nachgelegt ist besser (wie supabase/tests/schocken_test.sql)', () => {
  // Alle bleiben stehen; Würfel und Wurfzahl werden vorgegeben. Ergebnis = Platz Sieger + Platz Verlierer
  const round = (dice: number[][], rolls: number[]) => {
    const c = newCtx('schocken', ['A', 'B', 'C'], {}, seeded(3)); LOCAL_RULES.schocken.init(c)
    const order: string[] = [...c.m.state.round.order]
    order.forEach((_, i) => { Object.assign(c.m.state.round, { dice: dice[i], rollNo: rolls[i] }); play(c, 'schocken', 'schocken_stand') })
    return `${order.indexOf(c.m.state.last.winner)}${order.indexOf(c.m.state.last.loser)}`
  }
  const S = [5, 1, 1], Z = [6, 5, 3]
  it.each([['nachgelegt gewinnt', [S, S, Z], [2, 2, 2], '12'], ['weniger Würfe schlägt nachgelegt', [S, S, Z], [1, 2, 2], '02'], ['alle gleich', [S, S, S], [2, 2, 2], '20'],
    ['gleich schlecht: Vorleger verliert', [Z, S, Z], [2, 2, 2], '10'], ['gleich schlecht: mehr Würfe verliert', [Z, S, Z], [1, 2, 2], '12']] as [string, number[][], number[], string][])('%s', (_, d, r, want) => expect(round(d, r)).toBe(want))
})

it('SLF: wie viele 👎 lehnen ab', () => expect([2, 3, 4, 5, 6].map(slfVotesNeeded)).toEqual([1, 2, 2, 3, 3]))

describe('Stadt, Land, Fluss: eigene Kategorien (wie supabase/tests/match_test.sql)', () => {
  it('räumt auf: Leerzeichen, leere, doppelte, zu lange, höchstens 8', () => {
    expect(cleanCats(['  Dinge  im   Bad ', '', 'stadt', 'Stadt', 5, 'x'.repeat(30)])).toEqual(['Dinge im Bad', 'stadt', 'x'.repeat(24)])
    expect(cleanCats(Array.from({ length: 12 }, (_, i) => `K${i}`))).toHaveLength(8)
  })
  it('spielt mit eigenen Kategorien, zu wenige = Standard', () => {
    const c = newCtx('slf', ['A', 'B'], { cats: ['Ausrede', 'Kneipe', 'Dinge im Bad'] }, seeded(4)); LOCAL_RULES.slf.init(c)
    expect(c.m.settings.cats).toEqual(['Ausrede', 'Kneipe', 'Dinge im Bad'])
    const d = newCtx('slf', ['A', 'B'], { cats: ['Ausrede', 'ausrede', ' '] }, seeded(4)); LOCAL_RULES.slf.init(d)
    expect(d.m.settings.cats).toHaveLength(6)
  })
})
