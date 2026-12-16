import type { Config } from 'jest';
const config: Config = {
  displayName: 'unit', testEnvironment: 'node', preset: 'ts-jest',
  testMatch: ['<rootDir>/src/**/*.spec.ts', '<rootDir>/scripts/**/*.spec.ts'], clearMocks: true,
};
export default config;
