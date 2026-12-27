import { defineProject } from 'vitest/config';

export default defineProject({
  test: { name: 'sql', include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'] },
});
