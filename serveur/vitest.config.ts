import { defineProject } from 'vitest/config';

export default defineProject({
  test: { name: 'serveur', include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'] },
});
