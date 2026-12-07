module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  // The base config resolves modules the node16 way, which the builds and the
  // typecheck need; the test transform cannot use it. jest loads suites in a
  // CommonJS vm, and the specs reach for modules with a dynamic `import()` to
  // re-read a table after mutating it. That call only reaches CommonJS when
  // ts-jest transforms with type information: under a node16 module kind it
  // stays an ESM call the vm cannot make, and isolatedModules - which ts-jest
  // asks for in that hybrid mode - compiles one file at a time and cannot
  // follow it. The transform therefore compiles the CommonJS pair, which
  // TypeScript 6 spells node10; tsconfig.spec.json carries that and the
  // deprecation waiver it needs.
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { tsconfig: 'tsconfig.spec.json' }]
  },
  // sources import './x.js' so the ESM build is valid node ESM; the test run
  // compiles them to CommonJS, where the extension has to come off again
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  // the vendored deepmerge fork ships with the spec that pins the merge
  // semantics jest-config depends on and the poison payloads it must refuse, so
  // the fork is exercised rather than trusted
  roots: ['<rootDir>/spec', '<rootDir>/vendor/deepmerge'],
  collectCoverageFrom: ['src/**/*.ts', '!src/**/index.ts'],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'json-summary', 'lcov'],
  // The package is small and every branch is a decision a consumer depends on
  // (a status code, a path rule), so the floor is high rather than a formality.
  coverageThreshold: {
    global: {
      statements: 90,
      branches: 85,
      functions: 90,
      lines: 90
    }
  }
}
