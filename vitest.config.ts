import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: ['sql', 'serveur', 'web'],
    passWithNoTests: true,
  },
});
