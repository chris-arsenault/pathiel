import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { voltaflora } from "voltaflora/vite";

export default defineConfig({
  plugins: [voltaflora(), react()],
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    testTimeout: 15000,
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov"],
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.test.{ts,tsx}", "src/main.tsx"],
    },
  },
});
