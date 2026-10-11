import { defineConfig } from 'vitest/config'

// Needs a keyboard on USB and nothing else holding its serial port.
export default defineConfig({
  test: {
    include: ['test/device/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
})
