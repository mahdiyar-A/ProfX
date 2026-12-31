import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/ui',
  testMatch: '*.ui.ts',
  fullyParallel: true,
  workers: 3,
  timeout: 40_000,
  // On a laptop the installed browser is enough. CI installs its own.
  use: { ...(!process.env.CI && { channel: 'msedge' }), baseURL: 'http://127.0.0.1:4310', viewport: { width: 760, height: 900 } },
  webServer: { command: 'npx tsx tests/ui/serve.ts', url: 'http://127.0.0.1:4310', reuseExistingServer: true, timeout: 30_000 },
})
