// Neue Version veröffentlicht? Dann auf der Startseite still neu laden, nie mitten im Spiel.
let last = Date.now()
const mine = () => document.querySelector<HTMLScriptElement>('script[type=module][src*="assets/"]')?.getAttribute('src')
async function check() {
  if (document.visibilityState !== 'visible' || Date.now() - last < 5 * 60_000) return
  last = Date.now()
  try {
    const html = await (await fetch(`./index.html?v=${last}`, { cache: 'no-store' })).text()
    const m = mine()
    const home = ['', '#/'].includes(window.location.hash) && !document.querySelector('[role=dialog]')
    if (m && /assets\/index-/.test(html) && !html.includes(m)) { if (home) window.location.reload(); else last = 0 }
  } catch { /* offline */ }
}
export function watchUpdates() {
  document.addEventListener('visibilitychange', check)
  window.addEventListener('hashchange', check)
}
