import type { Config } from 'jest';
const config: Config = {
  projects: ['<rootDir>/jest.config.ts', '<rootDir>/test/jest-e2e.json'],
  collectCoverageFrom: ['<rootDir>/src/**/*.(t|j)s', '!<rootDir>/src/main.ts', '!<rootDir>/src/**/*.module.ts',
    '!<rootDir>/src/**/*.dto.ts', '!<rootDir>/src/**/*.spec.ts'],
  coverageThreshold: { global: { branches: 70, functions: 70, lines: 70, statements: 70 } },
};
export default config;
