import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // Tests must never touch the network; individual suites inject mock fetch.
    restoreMocks: true,
  },
});
