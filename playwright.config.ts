import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 60_000,
  // BASE_URL: URL de la web publicada (sin servidor local). Sin ella, se prueba contra npm run dev.
  use: { baseURL: process.env.BASE_URL ?? 'http://localhost:5173', viewport: { width: 390, height: 844 } },
  webServer: process.env.BASE_URL
    ? undefined
    : { command: 'npm run dev', url: 'http://localhost:5173', reuseExistingServer: true },
})
