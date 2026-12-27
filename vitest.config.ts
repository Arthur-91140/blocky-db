import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: ['sql', 'graphiques', 'serveur', 'web'],
    passWithNoTests: true,
  },
});
