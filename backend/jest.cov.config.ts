import type { Config } from 'jest';
const config: Config = {
  projects: ['<rootDir>/jest.config.ts', '<rootDir>/test/jest-e2e.json'],
  // Keep the shared test database serial, while recycling the isolated coverage process.
  maxWorkers: 1,
  workerIdleMemoryLimit: '64MB',
  coverageProvider: 'v8',
  coverageReporters: ['text', 'lcov', 'html'],
  collectCoverageFrom: ['<rootDir>/src/**/*.(t|j)s', '!<rootDir>/src/main.ts', '!<rootDir>/src/**/*.module.ts',
    '!<rootDir>/src/**/*.dto.ts', '!<rootDir>/src/**/*.spec.ts'],
  coverageThreshold: { global: { branches: 70, functions: 70, lines: 70, statements: 70 } },
};
export default config;
