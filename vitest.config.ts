import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json'],
      include: [
        'src/intelligence/qualityGate.ts',
        'src/core/tokenizer.ts',
        'src/intelligence/taskUnderstanding.ts',
        'src/intelligence/economicsAggregator.ts',
        'src/core/importGraph.ts',
        'src/intelligence/economicsEngine.ts',
        'src/cli/gain.ts',
        'src/cli/last.ts',
        'src/core/sessionLog.ts',
      ],
      thresholds: {
        lines: 70,
        functions: 70,
      },
    },
  },
});
