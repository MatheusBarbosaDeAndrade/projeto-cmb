import nextJest from "next/jest.js";

const createJestConfig = nextJest({ dir: "." });

export default createJestConfig({
  moduleDirectories: ["node_modules", "<rootDir>"],
  testEnvironment: "node",
  setupFiles: ["<rootDir>/tests/setup-env.js"],
  testTimeout: 60000,
});
