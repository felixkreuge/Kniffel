// Erzeugt src/games/vectors-saal.json aus den TS-Regeln. run.sh prüft dieselben Fälle gegen die SQL-Funktionen.
// Aufruf: npx vite-node scripts/gen-saal-vectors.ts
import { writeFileSync } from 'node:fs'
import { schockenHand } from '../src/games/schocken/rules'
import { mmPoints } from '../src/games/maumau/rules'
import { slfFirst, slfNorm, slfScore } from '../src/games/slf/rules'

const schocken = [] as { d: number[]; hand: ReturnType<typeof schockenHand> }[]
for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) for (let c = 1; c <= 6; c++) schocken.push({ d: [a, b, c], hand: schockenHand([a, b, c]) })
const mm = Array.from({ length: 32 }, (_, c) => ({ c, p: mmPoints(c) }))
const texts = ['Berlin', ' äpfel ', 'Ölsardine', 'Übersee-Hafen', 'Straße', 'ÄRGER', 'x', '', '  Köln am Rhein  ', 'Zürich!', 'ice-T 2']
const slfNormV = texts.map((t) => ({ t, norm: slfNorm(t), first: slfFirst(t) }))
const cats = ['Stadt', 'Land', 'Fluss']
const scoreCases = [
  { cats, letter: 'B', n: 3, reveal: { a: { Stadt: 'Berlin', Land: 'Belgien', Fluss: '' }, b: { Stadt: 'berlin', Land: 'Brasilien', Fluss: 'Bode' }, c: { Stadt: 'Bonn', Land: 'Polen', Fluss: 'Bode' } }, votes: {} },
  { cats, letter: 'Ö', n: 2, reveal: { a: { Stadt: 'Öhringen', Land: 'Österreich', Fluss: 'Oder' }, b: { Stadt: 'Oslo', Land: 'oesterreich', Fluss: '' } }, votes: { b: { Stadt: ['a'] } } },
  { cats, letter: 'K', n: 4, reveal: { a: { Stadt: 'Köln', Land: 'Kenia', Fluss: 'Kongo' }, b: { Stadt: 'Kiel', Land: 'Kenia', Fluss: 'Quatsch' }, c: { Stadt: 'Kassel', Land: '', Fluss: 'Kocher' }, d: { Stadt: '', Land: '', Fluss: 'Kongo' } },
    votes: { a: { Stadt: ['b', 'c'] }, b: { Land: ['a'] }, c: { Fluss: ['a', 'b', 'd'] } } },
]
const slfScoreV = scoreCases.map((x) => ({ ...x, points: slfScore(x.cats, x.letter, x.reveal, x.votes, x.n) }))
writeFileSync('src/games/vectors-saal.json', JSON.stringify({ schocken, mmPoints: mm, slfNorm: slfNormV, slfScore: slfScoreV }, null, 1) + '\n')
console.log(`✓ ${schocken.length + mm.length + slfNormV.length + slfScoreV.length} Saal-Vektoren geschrieben`)
