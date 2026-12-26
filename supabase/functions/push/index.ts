// Verschickt Web-Push-Nachrichten. Aufruf nur aus der Datenbank (push_dispatch, Migration 0019) mit geheimem Schlüssel.
// Secrets: PUSH_KEY, VAPID_PUBLIC, VAPID_PRIVATE. Deploy: siehe CLAUDE.md („Push“).
import webpush from 'npm:web-push@3.6.7'

const env = (k: string) => Deno.env.get(k) ?? ''
const vapidDetails = { subject: 'https://felixkreuge.github.io', publicKey: env('VAPID_PUBLIC'), privateKey: env('VAPID_PRIVATE') }

interface Sub { endpoint: string; p256dh: string; auth: string }

Deno.serve(async (req) => {
  if (!env('PUSH_KEY') || req.headers.get('x-push-key') !== env('PUSH_KEY')) return new Response('nein', { status: 401 })
  const { subs, payload } = (await req.json()) as { subs: Sub[]; payload: unknown }
  const status = await Promise.all(subs.map(async (s) => {
    try {
      const d = webpush.generateRequestDetails({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload),
        { vapidDetails, TTL: 12 * 3600, urgency: 'high' })
      const r = await fetch(d.endpoint, { method: 'POST', headers: d.headers as Record<string, string>, body: d.body, redirect: 'manual' })
      const text = r.ok ? '' : (await r.text()).slice(0, 200)
      if (!r.ok) console.log('Push abgelehnt', r.status, text)
      // 404/410: Gerät hat sich abgemeldet
      if (r.status === 404 || r.status === 410) {
        const del = await fetch(`${env('SUPABASE_URL')}/rest/v1/push_subs?endpoint=eq.${encodeURIComponent(s.endpoint)}`, {
          method: 'DELETE', headers: { apikey: env('SUPABASE_SERVICE_ROLE_KEY'), Authorization: `Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}` },
        })
        if (!del.ok) console.log('Aufräumen fehlgeschlagen', del.status, (await del.text()).slice(0, 200))
      }
      return r.status
    } catch (e) { console.log('Push-Fehler', String(e)); return 0 }
  }))
  return Response.json({ status })
})
