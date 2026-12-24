import { defineConfig } from '@playwright/test';

const isCI = process.env['CI'] !== undefined;

export default defineConfig({
  testDir: 'e2e',
  // Las máquinas de GitHub son más lentas y no tienen tarjeta gráfica.
  timeout: isCI ? 90_000 : 30_000,
  expect: { timeout: isCI ? 15_000 : 5_000 },
  retries: isCI ? 1 : 0,
  // En GitHub, cada fallo aparece como anotación en la ejecución, sin abrir el registro.
  reporter: isCI ? [['github'], ['list']] : 'list',
  use: { trace: isCI ? 'retain-on-failure' : 'off' },
  fullyParallel: true,
});
