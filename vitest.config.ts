import path from "path";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

const sharedResolve = {
  alias: {
    "@": path.resolve(__dirname, "./src"),
    "@datarights/database": path.resolve(
      __dirname,
      "./packages/database/src/index.ts",
    ),
    "@datarights/database/client": path.resolve(
      __dirname,
      "./packages/database/src/client.ts",
    ),
    "@datarights/shared": path.resolve(
      __dirname,
      "./packages/shared/src/index.ts",
    ),
  },
};

export default defineConfig({
  resolve: sharedResolve,
  test: {
    sequence: { concurrent: false },
    projects: [
      {
        plugins: [react()],
        resolve: sharedResolve,
        test: {
          name: "unit",
          environment: "jsdom",
          globals: false,
          setupFiles: ["./tests/helpers/setup.ts"],
          include: ["tests/unit/**/*.test.{ts,tsx}"],
        },
      },
      {
        plugins: [react()],
        resolve: sharedResolve,
        test: {
          name: "integration-ui",
          environment: "jsdom",
          globals: false,
          setupFiles: ["./tests/helpers/setup.ts"],
          include: ["tests/integration-ui/**/*.test.{ts,tsx}"],
          testTimeout: 15_000,
        },
      },
      {
        resolve: sharedResolve,
        test: {
          name: "integration",
          environment: "node",
          globals: false,
          include: ["tests/integration/**/*.test.ts"],
          hookTimeout: 60_000,
          testTimeout: 60_000,
        },
      },
    ],
  },
})