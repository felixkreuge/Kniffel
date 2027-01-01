import { describe, expect, it } from 'vitest'
import { Chat, ChatMsg, atQuery, chatTitle, gameLabel, isBigEmoji, lastLine, mergeMsgs, preview, quietPath, splitText, sysText } from './chatText'

const msg = (x: Partial<ChatMsg>): ChatMsg => ({ id: 1, chat_id: 'c', user_id: 'u', name: 'Timo', kind: 'text', body: 'Hi', reply_to: null, data: {}, reactions: {}, mentions: [], gone: false, nonce: null, created_at: '', ...x })

describe('Nachrichten einsortieren', () => {
  it('nach Nummer, ohne Doppelte, Änderungen ersetzen', () => {
    const r = mergeMsgs([msg({ id: 3 }), msg({ id: 5 })], [msg({ id: 4 }), msg({ id: 5, body: 'neu' })])
    expect(r.map((m) => m.id)).toEqual([3, 4, 5]); expect(r[2].body).toBe('neu')
  })
  it('unterwegs steht am Ende und wird durch die echte ersetzt, egal wer zuerst da ist', () => {
    const w = msg({ id: 1e15, nonce: 'n', state: 'send' })
    expect(mergeMsgs([msg({ id: 9 })], [w]).map((m) => m.id)).toEqual([9, 1e15])
    expect(mergeMsgs([msg({ id: 9 }), w], [msg({ id: 10, nonce: 'n' })]).map((m) => m.id)).toEqual([9, 10])
    expect(mergeMsgs([msg({ id: 10, nonce: 'n' })], [w]).map((m) => m.id)).toEqual([10])
  })
})
describe('Texte', () => {
  const members = ['Felix', 'Timo', 'Paul'].map((name, i) => ({ id: String(i), name, online: true, read: 0 }))
  it('Titel', () => {
    expect(chatTitle({ name: 'Runde', members }, '0')).toBe('Runde')
    expect(chatTitle({ name: null, members }, '0')).toBe('Timo und Paul')
    expect(chatTitle({ name: null, members: [members[0]] } as Chat, '0')).toBe('Nur du')
  })
  it('System und Vorschau', () => {
    expect(sysText(msg({ kind: 'sys', data: { t: 'add', ids: ['me', 'x'], names: ['Felix', 'Paul'] } }), 'me')).toBe('Timo hat dich und Paul dazugeholt')
    expect(sysText(msg({ kind: 'sys', user_id: 'me', data: { t: 'start' } }), 'me')).toBe('Du hast den Chat gestartet')
    expect(lastLine(msg({}), 'me')).toBe('Timo: Hi')
    expect(preview(msg({ kind: 'photo', body: null }))).toBe('📷 Foto')
    expect(preview(msg({ gone: true }))).toBe('Nachricht gelöscht')
    expect(preview(msg({ kind: 'result', data: { game: 'kniffel6', list: [{ name: 'Paul', win: true }] } }))).toBe('🏆 6er-Kniffel: Paul')
    expect(gameLabel({ game: 'ships', multi: true }).name).toBe('Seeschlacht')
  })
  it('@Namen und Links', () => {
    expect(splitText('Hey @Timo und @Tim!', ['Tim', 'Timo'])).toEqual([{ t: 'text', v: 'Hey ' }, { t: 'at', v: '@Timo' }, { t: 'text', v: ' und ' }, { t: 'at', v: '@Tim' }, { t: 'text', v: '!' }])
    expect(splitText('@Timon', ['Tim', 'Timo'])).toEqual([{ t: 'text', v: '@Timon' }])
    expect(splitText('guck https://x.de/a?b=1.', [])).toEqual([{ t: 'text', v: 'guck ' }, { t: 'link', v: 'https://x.de/a?b=1' }, { t: 'text', v: '.' }])
    expect(atQuery('na @Ti', 6)).toBe('ti'); expect(atQuery('@', 1)).toBe(''); expect(atQuery('x@y', 3)).toBeNull(); expect(atQuery('@Timo ', 6)).toBeNull()
  })
  it('große Emojis', () => {
    for (const t of ['🔥', '❤️', '😂😂😂', '👍🏽', '👨‍👩‍👧']) expect(isBigEmoji(t)).toBe(true)
    for (const t of ['123', 'ok 👍', '😂😂😂😂', '#']) expect(isBigEmoji(t)).toBe(false)
  })
  it('ruhig während der Partie', () => {
    for (const p of ['/game/1', '/match/1', '/local/pass', '/casino/slots', '/zettel/1']) expect(quietPath(p)).toBe(true)
    for (const p of ['/', '/casino', '/casino/poker', '/shop', '/stats', '/profil', '/chat/1']) expect(quietPath(p)).toBe(false)
  })
})
