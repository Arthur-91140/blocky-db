import { defineProject } from 'vitest/config';

export default defineProject({
  test: { name: 'graphiques', include: ['tests/**/*.test.ts'] },
});
