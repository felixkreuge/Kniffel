import { createServer } from 'node:net'
import type { FullConfig } from '@playwright/test'

/** Alle Tests teilen sich drei Accounts und die echte Datenbank: nie parallel, auch nicht in zwei Terminals */
export default async function setup(config: FullConfig) {
  if (config.workers > 1) throw new Error('E2E nur mit --workers 1: Alle Tests teilen sich drei Accounts auf der echten Datenbank.')
  const lock = createServer()
  await new Promise<void>((ok, no) => {
    lock.once('error', () => no(new Error('Es läuft schon ein E2E-Lauf. Erst warten, dann neu starten.')))
    lock.listen(4999, '127.0.0.1', ok)
  })
  return () => new Promise<void>((ok) => lock.close(() => ok()))
}
