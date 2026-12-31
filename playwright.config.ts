import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  timeout: 240_000,
  expect: { timeout: 15_000 },
  // Drei feste Testaccounts, echte Datenbank: immer nur ein Test zur Zeit (globalSetup passt auf)
  workers: 1,
  globalSetup: './e2e/setup.ts',
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4173', ...devices['iPhone 13'], browserName: 'chromium', trace: 'off' },
  webServer: { command: 'npx vite build && npx vite preview --port 4173 --strictPort', port: 4173, reuseExistingServer: true, timeout: 120_000 },
})
