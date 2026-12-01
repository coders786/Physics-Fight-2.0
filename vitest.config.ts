import { defineConfig } from 'vitest/config';

/**
 * Unit-test configuration.
 *
 * Deliberately separate from `vite.config.ts`: these checks are pure-logic tests
 * that run in plain Node with no browser, no DOM, no canvas and no Phaser boot.
 * Every module under test is side-effect free by design, which is what allows the
 * engine/HUD fixes to be verified without any headless-browser tooling.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globals: false,
    restoreMocks: true,
  },
});
