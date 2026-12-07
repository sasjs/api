module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  // The base config resolves modules the node16 way, which is what the three
  // builds need and what the typecheck runs. The test transform cannot: jest
  // loads suites in a CommonJS vm, and several specs reach for modules with a
  // dynamic `import()` (to re-read a table after mutating it), which only
  // survives when ts-jest transforms with type information. A node16 module
  // kind leaves that `import()` as an ESM call the vm cannot make, and
  // isolatedModules - ts-jest's suggestion for its hybrid mode - turns the
  // transform single-file and fails those ten specs. So the transform gets the
  // CJS pair, which TypeScript 6 offers only as node10, silenced here and here
  // only; see tsconfig.spec.json.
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
