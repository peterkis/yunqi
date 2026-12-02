import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const readJson = (path) =>
  JSON.parse(readFileSync(join(root, path), 'utf8'));
const { findWorkbenchGovernanceViolations } = await import(
  '../scripts/check-yunqi-workbench-governance.mjs'
);
const checker = resolve(
  root,
  'scripts/check-yunqi-workbench-governance.mjs',
);

const allowedRuntimeDependencies = {
  '@tanstack/react-query': '5.101.2',
  '@yunqi/client': 'workspace:*',
  '@yunqi/contracts': 'workspace:*',
  lenis: '1.3.27',
  'lucide-react': '1.78.0',
  react: '19.2.7',
  'react-dom': '19.2.7',
  'react-router-dom': '7.18.1',
};

for (const source of [
  "export const terms = ['大寒', '春分', '小满', '大暑', '秋分', '小雪'];",
  "export const terms = ['秋分', '小雪'] as const;",
  'export const terms = [`大暑`, `秋分`] satisfies readonly string[];',
  "export const terms = [('大' + '寒'), ('春分' as string)];",
  "export const terms = [['大寒', '小雪']];",
  "export const terms = [['大寒'], ['小雪']];",
  "export const terms = [{ start: '大寒', end: '春分' }];",
  "export const terms = ['大寒交界', '春分后13日'];",
  "export const terms = [`${'大寒'}`, '小雪'];",
]) {
  test(`rejects a production six-qi boundary array: ${source}`, async () => {
    const fixture = createFixture({ relativeSourcePath: 'lib/stage-labels.ts', source });
    const violations = await findWorkbenchGovernanceViolations(fixture);
    assert.ok(violations.some((violation) => /static six-qi boundary term arrays/.test(violation)), violations.join('\n'));
  });
}

for (const source of [
  "export const labels = ['大寒', '交界'];",
  "export const labels = ['大寒', '大寒'];",
  "export const labels = ['芒种', '处暑', '立冬'];",
  "export const range = '秋分 → 小雪';",
  "// ['大寒', '春分']\nexport const labels = [];",
  "export const labels = [step.startTerm, step.endTerm];",
  "export type Labels = ['大寒', '春分'];",
]) {
  test(`allows presentation without a static boundary array: ${source}`, async () => {
    const fixture = createFixture({ relativeSourcePath: 'lib/stage-labels.ts', source });
    assert.deepEqual(await findWorkbenchGovernanceViolations(fixture), []);
  });
}

for (const relativeSourcePath of ['lib/stage.test.ts', 'lib/stage.spec.tsx', 'test/labels.ts', '__tests__/labels.ts']) {
  test(`allows boundary arrays in excluded test source: ${relativeSourcePath}`, async () => {
    const fixture = createFixture({ relativeSourcePath, source: "export const terms = ['大寒', '春分'];" });
    assert.deepEqual(await findWorkbenchGovernanceViolations(fixture), []);
  });
}

for (const target of ['hidden.test.tsx', 'hidden.spec.ts', 'hidden.fixture.tsx',
  'fixtures/hidden.ts', '__fixtures__/hidden.ts', 'test/hidden.ts', '__tests__/hidden.ts']) {
  test(`rejects production import of excluded source ${target}`, async () => {
    const fixture = createFixture({ relativeSourcePath: 'main.tsx', source: `import './${target}';` });
    writeFixtureFile(fixture, `apps/yunqi-workbench/src/${target}`, 'export const hidden = 1;');
    const violations = await findWorkbenchGovernanceViolations(fixture);
    assert.ok(violations.some((v) => /excluded|production.*import/.test(v)), violations.join('\n'));
  });
}

test('rejects a source directory junction escaping the Workbench', async () => {
  const fixture = createFixture({ relativeSourcePath: 'main.tsx', source: "import './linked/hidden';" });
  writeFixtureFile(fixture, 'outside/hidden.ts', 'export const hidden = 1;');
  symlinkSync(join(fixture, 'outside'), join(fixture, 'apps/yunqi-workbench/src/linked'), 'junction');
  const violations = await findWorkbenchGovernanceViolations(fixture);
  assert.ok(violations.some((v) => /symbolic link/.test(v)), violations.join('\n'));
});

test('rejects a linked source file instead of silently skipping it', async (t) => {
  const fixture = createFixture({ relativeSourcePath: 'main.tsx', source: "import './linked';" });
  writeFixtureFile(fixture, 'outside.ts', 'export const hidden = 1;');
  try {
    symlinkSync(join(fixture, 'outside.ts'), join(fixture, 'apps/yunqi-workbench/src/linked.ts'), 'file');
  } catch (error) {
    if (error.code === 'EPERM') { t.skip('OS does not grant file symlink creation'); return; }
    throw error;
  }
  const violations = await findWorkbenchGovernanceViolations(fixture);
  assert.ok(violations.some((v) => /symbolic link/.test(v)), violations.join('\n'));
});

test('rejects an HTML entrypoint into excluded production source', async () => {
  const fixture = createFixture({ indexHtml: '<html lang="zh-CN"><script type="module" src="/src/hidden.test.tsx"></script></html>' });
  const violations = await findWorkbenchGovernanceViolations(fixture);
  assert.ok(violations.some((v) => /entrypoint/.test(v)), violations.join('\n'));
});

test('rejects excluded source reached through a runtime re-export barrel', async () => {
  const fixture = createFixture({ relativeSourcePath: 'main.tsx', source: "import './barrel';" });
  writeFixtureFile(fixture, 'apps/yunqi-workbench/src/barrel.ts', "export * from './hidden.test';");
  writeFixtureFile(fixture, 'apps/yunqi-workbench/src/hidden.test.ts', 'export const hidden = 1;');
  assert.ok((await findWorkbenchGovernanceViolations(fixture)).some((v) => /production import.*excluded/.test(v)));
});

test('pending rule provenance forbids a frozen-rule claim in production copy', async () => {
  const fixture = createFixture({ source: 'export const Panel = () => <p>运气年来自冻结规则结果。</p>;' });
  writeFixtureFile(fixture, 'rules/RULE_FREEZE_NOTE.md', '状态： 待正式冻结。');
  const violations = await findWorkbenchGovernanceViolations(fixture);
  assert.ok(violations.some((v) => /rule.*freeze|冻结/.test(v)), violations.join('\n'));
});

for (const source of [
  "export const load = () => import('@yunqi/' + 'domain');",
  "export const load = () => import(`axios`);",
  "const g = globalThis; export const C = g['Da' + 'te'];",
  "export const C = window['Tem' + 'poral'];",
]) {
  test(`rejects opaque Workbench capability: ${source}`, async () => {
    const fixture = createFixture({ relativeSourcePath: 'lib/opaque.ts', source });
    const violations = await findWorkbenchGovernanceViolations(fixture);
    assert.ok(violations.some((v) => v.includes('opaque.ts')), violations.join('\n'));
  });
}

function writeFixtureFile(fixtureRoot, relativePath, source) {
  const target = join(fixtureRoot, relativePath);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, source, 'utf8');
}

function createFixture({
  dependencies = allowedRuntimeDependencies,
  devDependencies = { vitest: '4.1.10' },
  indexHtml,
  optionalDependencies,
  peerDependencies,
  relativeSourcePath = 'components/Fixture.tsx',
  source = 'export function Fixture() { return <main />; }',
} = {}) {
  const fixtureRoot = mkdtempSync(
    join(tmpdir(), 'yunqi-workbench-governance-'),
  );

  writeFixtureFile(
    fixtureRoot,
    'apps/yunqi-workbench/package.json',
    JSON.stringify({
      name: '@yunqi/workbench',
      private: true,
      dependencies,
      devDependencies,
      optionalDependencies,
      peerDependencies,
    }),
  );
  writeFixtureFile(
    fixtureRoot,
    join('apps/yunqi-workbench/src', relativeSourcePath),
    source,
  );
  if (indexHtml !== undefined) {
    writeFixtureFile(
      fixtureRoot,
      'apps/yunqi-workbench/index.html',
      indexHtml,
    );
  }

  return fixtureRoot;
}

const inquiryModelSources = {
  'audit-context.ts': `
    export interface AuditContextModel {
      readonly actorId: string;
      readonly action: string;
      readonly timestamp: string;
      readonly targetId?: string;
    }
  `,
  'inquiry-context.ts': `
    export interface InquiryContextModel {
      readonly id: string;
      readonly patientId: string;
    }
  `,
  'observation-context.ts': `
    export interface ObservationContextModel {
      readonly id: string;
      readonly inquiryId: string;
      readonly category?: string;
      readonly recordedValue?: unknown;
    }
  `,
  'patient-context.ts': `
    export interface PatientContextModel {
      readonly id: string;
      readonly displayName?: string;
    }
  `,
  'permission-context.ts': `
    export interface PermissionContextModel {
      readonly actorId: string;
    }
  `,
  'index.ts': `
    export type { AuditContextModel } from './audit-context';
    export type { InquiryContextModel } from './inquiry-context';
    export type { ObservationContextModel } from './observation-context';
    export type { PatientContextModel } from './patient-context';
    export type { PermissionContextModel } from './permission-context';
  `,
};

function createInquiryModelFixture(overrides = {}) {
  const fixtureRoot = createFixture();
  for (const [fileName, source] of Object.entries({
    ...inquiryModelSources,
    ...overrides,
  })) {
    writeFixtureFile(
      fixtureRoot,
      `apps/yunqi-workbench/src/features/inquiry/models/${fileName}`,
      source,
    );
  }
  return fixtureRoot;
}

async function assertMutationRejected({
  dependencies,
  devDependencies,
  indexHtml,
  optionalDependencies,
  peerDependencies,
  relativeSourcePath,
  source,
  expected,
}) {
  const fixtureRoot = createFixture({
    dependencies,
    devDependencies,
    indexHtml,
    optionalDependencies,
    peerDependencies,
    relativeSourcePath,
    source,
  });
  const violations = await findWorkbenchGovernanceViolations(fixtureRoot);

  assert.ok(
    violations.some((violation) => expected.test(violation)),
    `Expected ${expected}, received:\n${violations.join('\n')}`,
  );
  assert.ok(
    violations.every((violation) =>
      violation.startsWith('apps/yunqi-workbench/'),
    ),
    `Every violation must be path-qualified:\n${violations.join('\n')}`,
  );
}

test('Workbench workspace and versions are pinned', () => {
  const app = readJson('apps/yunqi-workbench/package.json');
  const workspace = readFileSync(join(root, 'pnpm-workspace.yaml'), 'utf8');
  const rootPackage = readJson('package.json');

  assert.equal(app.name, '@yunqi/workbench');
  assert.equal(app.engines.node, '>=22');
  assert.equal(app.dependencies.react, '19.2.7');
  assert.equal(app.dependencies['react-dom'], '19.2.7');
  assert.equal(app.dependencies['@tanstack/react-query'], '5.101.2');
  assert.equal(app.dependencies['@yunqi/client'], 'workspace:*');
  assert.equal(app.dependencies['@yunqi/contracts'], 'workspace:*');
  assert.equal(rootPackage.engines.node, '>=22');
  assert.match(workspace, /apps\/\*/);
  assert.equal(app.dependencies['react-router-dom'], '7.18.1');
  assert.equal(app.dependencies.lenis, '1.3.27');
  assert.equal(app.dependencies['lucide-react'], '1.78.0');
  assert.doesNotMatch(JSON.stringify(app), /next|axios/);
});

test('production Workbench has no governance violations', async () => {
  assert.deepEqual(await findWorkbenchGovernanceViolations(root), []);
});

test('allows development-only dependencies without treating them as runtime', async () => {
  const fixtureRoot = createFixture({
    devDependencies: {
      '@testing-library/react': '16.3.2',
      typescript: '7.0.2',
      vitest: '4.1.10',
    },
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

for (const [label, source] of [
  [
    'static import',
    "import helper from 'runtime-helper';\nexport { helper };",
  ],
  [
    'dynamic import',
    "export const helper = import('runtime-helper');",
  ],
  [
    'require call',
    "export const helper = require('runtime-helper');",
  ],
  [
    'empty named import',
    "import {} from 'runtime-helper';",
  ],
]) {
  test(`rejects a devDependency-only bare runtime ${label} in production source`, async () => {
    await assertMutationRejected({
      devDependencies: {
        'runtime-helper': '1.0.0',
        vitest: '4.1.10',
      },
      relativeSourcePath: 'components/RuntimeHelper.ts',
      source,
      expected:
        /components\/RuntimeHelper\.ts: runtime import runtime-helper is not in the Workbench allowlist/,
    });
  });
}

test('rejects an npm-aliased bare runtime import in production source', async () => {
  await assertMutationRejected({
    devDependencies: {
      'runtime-helper': 'npm:react@19.2.7',
      vitest: '4.1.10',
    },
    relativeSourcePath: 'features/runtime-helper.ts',
    source: "import helper from 'runtime-helper';\nexport { helper };",
    expected:
      /features\/runtime-helper\.ts: runtime import runtime-helper is not in the Workbench allowlist/,
  });
});

test('allows type-only bare imports in production source', async () => {
  const fixtureRoot = createFixture({
    devDependencies: {
      'runtime-helper': '1.0.0',
      vitest: '4.1.10',
    },
    relativeSourcePath: 'models/runtime-helper.ts',
    source: `
      import type Helper from 'runtime-helper';
      export type { Helper as RuntimeHelper } from 'runtime-helper';
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('does not treat test source or root tool configuration as production runtime imports', async () => {
  const fixtureRoot = createFixture({
    devDependencies: {
      'runtime-helper': '1.0.0',
      vitest: '4.1.10',
    },
    relativeSourcePath: 'test/runtime-helper.ts',
    source: "import helper from 'runtime-helper';\nexport { helper };",
  });
  writeFixtureFile(
    fixtureRoot,
    'apps/yunqi-workbench/vite.config.ts',
    "import helper from 'runtime-helper';\nexport default helper;",
  );

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('rejects a Workbench document language other than zh-CN', async () => {
  await assertMutationRejected({
    indexHtml: '<!doctype html><html lang="en"><body></body></html>',
    expected:
      /apps\/yunqi-workbench\/index\.html: document language must be zh-CN/,
  });
});

test('allows a zh-CN Workbench document language', async () => {
  const fixtureRoot = createFixture({
    indexHtml:
      '<!doctype html><html lang="zh-CN"><body></body></html>',
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

for (const [group, dependency] of [
  ['peerDependencies', 'unlisted-router'],
  ['optionalDependencies', 'axios'],
]) {
  test(`rejects ${group} runtime dependency ${dependency}`, async () => {
    await assertMutationRejected({
      [group]: { [dependency]: '1.0.0' },
      expected: new RegExp(
        `package\\.json: runtime dependency ${dependency} is not allowed \\(${group}\\)`,
      ),
    });
  });
}

for (const dependency of [
  '@yunqi/service',
  '@yunqi/domain',
  'axios',
  'unlisted-router',
]) {
  test(`rejects runtime dependency ${dependency}`, async () => {
    await assertMutationRejected({
      dependencies: {
        ...allowedRuntimeDependencies,
        [dependency]: '1.0.0',
      },
      expected: new RegExp(
        `package\\.json: runtime dependency ${dependency.replace(
          /[.*+?^${}()|[\]\\]/g,
          '\\$&',
        )} is not allowed`,
      ),
    });
  });
}

for (const [packageName, source] of [
  [
    '@yunqi/service',
    "import { forbidden } from '@yunqi/service';\nexport { forbidden };",
  ],
  [
    '@yunqi/domain',
    "const forbidden = require('@yunqi/domain');\nexport { forbidden };",
  ],
  [
    'axios',
    "import axios from 'axios';\nexport { axios };",
  ],
  ['unlisted-router', "export const router = import('unlisted-router');"],
]) {
  test(`rejects source import from ${packageName}`, async () => {
    await assertMutationRejected({
      devDependencies: {
        [packageName]: '1.0.0',
        vitest: '4.1.10',
      },
      relativeSourcePath: 'features/fixture.ts',
      source,
      expected:
        packageName === 'unlisted-router'
          ? /features\/fixture\.ts: runtime import unlisted-router is not in the Workbench allowlist/
          : new RegExp(
              `features/fixture\\.ts: forbidden import ${packageName.replace(
                /[.*+?^${}()|[\]\\]/g,
                '\\$&',
              )}`,
            ),
    });
  });
}

test('allows the approved react-router-dom runtime dependency and import', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath: 'app/RouterFixture.tsx',
    source: `
      import { Routes } from 'react-router-dom';
      export function RouterFixture() { return <Routes />; }
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

for (const [label, relativeSourcePath, source] of [
  [
    'Service',
    'features/fixture.ts',
    "import '../../../../packages/yunqi-service/src/index.ts';",
  ],
  [
    'Domain with Windows separators',
    'app/fixture.ts',
    "const domain = require('..\\\\..\\\\..\\\\..\\\\packages\\\\yunqi-domain\\\\src\\\\index.ts');",
  ],
]) {
  test(`rejects relative import escaping to ${label}`, async () => {
    await assertMutationRejected({
      relativeSourcePath,
      source,
      expected: new RegExp(
        `${relativeSourcePath.replaceAll('.', '\\.').replaceAll('/', '\\/')}.*relative import.*escapes apps/yunqi-workbench`,
      ),
    });
  });
}

test('rejects an absolute local import path', async () => {
  const fixtureRoot = createFixture();
  const absoluteTarget = join(
    fixtureRoot,
    'packages/yunqi-service/src/index.ts',
  ).replaceAll('\\', '/');
  writeFixtureFile(
    fixtureRoot,
    'apps/yunqi-workbench/src/features/absolute.ts',
    `import '${absoluteTarget}';`,
  );
  const violations =
    await findWorkbenchGovernanceViolations(fixtureRoot);

  assert.ok(
    violations.some((violation) =>
      /features\/absolute\.ts: absolute local import .* is forbidden/.test(
        violation,
      ),
    ),
    violations.join('\n'),
  );
});

test('allows an app-relative import that stays inside the Workbench', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath: 'app/App.ts',
    source: "import { Fixture } from '../components/Fixture';\nexport { Fixture };",
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('allows client-context usage in a TSX feature hook', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath: 'features/yunqi/hooks/useCurrent.tsx',
    source: `
      export function useCurrent(client) {
        return client.getCurrent();
      }
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('allows client runtime ownership in TSX provider infrastructure', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath: 'providers/YunQiClientProvider.tsx',
    source: `
      import { createYunQiClient } from '@yunqi/client';
      export const client = createYunQiClient(transport);
      export const current = client.getCurrent;
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('allows a type-only client import in component source', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath: 'components/Typed.ts',
    source: `
      import React from 'react';
      import type { YunQiClient } from '@yunqi/client';
      export interface Props { readonly client: YunQiClient; }
      export const element = React.createElement('main');
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('rejects a runtime client import in component source', async () => {
  await assertMutationRejected({
    relativeSourcePath: 'components/ClientOwner.ts',
    source: `
      import { createYunQiClient } from '@yunqi/client';
      export const client = createYunQiClient(transport);
    `,
    expected:
      /components\/ClientOwner\.ts: runtime @yunqi\/client import\/re-export is forbidden in component source/,
  });
});

test('rejects an empty named client import in component source', async () => {
  await assertMutationRejected({
    relativeSourcePath: 'components/EmptyClientImport.ts',
    source: "import {} from '@yunqi/client';",
    expected:
      /components\/EmptyClientImport\.ts: runtime @yunqi\/client import\/re-export is forbidden in component source/,
  });
});

for (const [label, source] of [
  [
    'named runtime re-export',
    "export { createYunQiClient } from '@yunqi/client';",
  ],
  [
    'star runtime re-export',
    "export * from '@yunqi/client';",
  ],
  [
    'multiline runtime re-export',
    `export {
      createFetchTransport,
      createYunQiClient,
    } from '@yunqi/client';`,
  ],
  [
    'mixed type and runtime re-export',
    `export {
      type YunQiClient,
      createYunQiClient,
    } from '@yunqi/client';`,
  ],
]) {
  test(`rejects ${label} in component source`, async () => {
    await assertMutationRejected({
      relativeSourcePath: 'components/ClientExports.ts',
      source,
      expected:
        /components\/ClientExports\.ts: runtime @yunqi\/client import\/re-export is forbidden in component source/,
    });
  });
}

for (const [label, source] of [
  [
    'export type declaration',
    "export type { YunQiClient } from '@yunqi/client';",
  ],
  [
    'type-only named re-export',
    "export { type YunQiClient } from '@yunqi/client';",
  ],
]) {
  test(`allows ${label} in component source`, async () => {
    const fixtureRoot = createFixture({
      relativeSourcePath: 'components/ClientTypes.ts',
      source,
    });

    assert.deepEqual(
      await findWorkbenchGovernanceViolations(fixtureRoot),
      [],
    );
  });
}

test('rejects direct fetch in component source', async () => {
  await assertMutationRejected({
    source:
      "export function Fixture() { fetch('/health'); return <main />; }",
    expected: /components\/Fixture\.tsx: direct fetch is forbidden/,
  });
});

test('rejects aliased global fetch in component source', async () => {
  await assertMutationRejected({
    source: "const request = globalThis.fetch; export async function load() { return request('/health'); }",
    expected: /components\/Fixture\.tsx: .*fetch.*forbidden/,
  });
});

test('rejects global fetch through an assigned browser alias', async () => {
  await assertMutationRejected({
    source: "let browser: Window; browser = window; export const request = () => browser.fetch('/health');",
    expected: /fetch.*forbidden/,
  });
});

for (const [label, source] of [
  ['optional invocation', "export const load = () => globalThis.fetch?.('/health');"],
  ['bare reference', 'export const request = fetch;'],
  ['bracket reference', "export const request = window['fetch'];"],
  ['global object alias', 'const browser = window; export const request = browser.fetch;'],
  ['nested global object', "export const request = window.self.fetch('/health');"],
  ['destructured global object', 'const { window: browser } = globalThis; export const request = browser.fetch;'],
  ['destructured reference', 'const { fetch: request } = self; export { request };'],
  ['shorthand reference', 'export const transport = { fetch };'],
]) {
  test(`rejects global fetch capability via ${label}`, async () => {
    await assertMutationRejected({ source, expected: /fetch.*forbidden/ });
  });
}

for (const [label, source] of [
  ['local function', "function fetch() { return 'local'; } export const value = fetch();"],
  ['parameter', 'export function read(fetch) { return fetch(); }'],
  ['object method', 'const repository = { fetch() { return 1; } }; export const value = repository.fetch();'],
  ['shadowed global object', 'export function read(window) { return window.fetch(); }'],
  ['local shorthand', 'const fetch = () => 1; export const repository = { fetch };'],
  ['assigned local object', 'let browser; browser = { fetch() { return 1; } }; export const value = browser.fetch();'],
  ['shadowed assigned object', 'let browser = window; export function read() { let browser; browser = { fetch() { return 1; } }; return browser.fetch(); }'],
  ['type-only reference', 'export type Request = typeof fetch;'],
  ['text and comments', "// fetch('/health')\nexport const label = 'fetch(example)';"],
]) {
  test(`allows ${label} without browser fetch capability`, async () => {
    const root = createFixture({ source });
    assert.deepEqual(await findWorkbenchGovernanceViolations(root), []);
  });
}

test('rejects global fetch destructuring assignment', async () => {
  await assertMutationRejected({
    source: 'let request; ({ fetch: request } = window); export { request };',
    expected: /fetch.*forbidden/,
  });
});

test('rejects direct YunQi API path in component source', async () => {
  await assertMutationRejected({
    source:
      "export function Fixture() { return <main data-path='/api/v1/yunqi/current' />; }",
    expected:
      /components\/Fixture\.tsx: direct YunQi API path is forbidden/,
  });
});

test('rejects direct YunQi client method call in component source', async () => {
  await assertMutationRejected({
    source:
      'export function Fixture() { yunqiClient.getCurrent(); return <main />; }',
    expected:
      /components\/Fixture\.tsx: direct YunQi client method access is forbidden/,
  });
});

test('rejects direct client calls in non-TSX component responsibility paths', async () => {
  await assertMutationRejected({
    relativeSourcePath: 'components/Foo.ts',
    source: `
      import React from 'react';
      export function Foo() {
        yunqiClient.getCurrent();
        return React.createElement('main');
      }
    `,
    expected:
      /components\/Foo\.ts: direct YunQi client method access is forbidden/,
  });
});

for (const method of ['getCurrent', 'getYear', 'calculate']) {
  test(`rejects bracket access to client method ${method}`, async () => {
    await assertMutationRejected({
      relativeSourcePath: `features/yunqi/components/${method}.js`,
      source: `
        export function Card() {
          client['${method}']();
          return null;
        }
      `,
      expected: new RegExp(
        `features/yunqi/components/${method}\\.js: direct YunQi client method access is forbidden`,
      ),
    });
  });
}

test('rejects optional client method invocation in component source', async () => {
  await assertMutationRejected({
    source: `
      export function Fixture() {
        client.getCurrent?.();
        return null;
      }
    `,
    expected:
      /components\/Fixture\.tsx: direct YunQi client method access is forbidden/,
  });
});

test('rejects taking a client method reference in component source', async () => {
  await assertMutationRejected({
    source: `
      export function Fixture() {
        const current = yunqiClient.getCurrent;
        return current;
      }
    `,
    expected:
      /components\/Fixture\.tsx: direct YunQi client method access is forbidden/,
  });
});

test('rejects a client method behind a TS angle-bracket assertion', async () => {
  await assertMutationRejected({
    relativeSourcePath: 'components/AngleAssertion.ts',
    source: `
      export function read(client) {
        const current = <unknown>client.getCurrent;
        return current;
      }
    `,
    expected:
      /components\/AngleAssertion\.ts: direct YunQi client method access is forbidden/,
  });
});

test('rejects an asserted static client method key', async () => {
  await assertMutationRejected({
    source: `
      export function Fixture({ client }) {
        return client['getCurrent' as const]();
      }
    `,
    expected:
      /components\/Fixture\.tsx: direct YunQi client method access is forbidden/,
  });
});

test('rejects a satisfies-wrapped client method destructuring key', async () => {
  await assertMutationRejected({
    source: `
      export function Fixture({ client }) {
        const { ['getCurrent' satisfies string]: load } = client;
        return load;
      }
    `,
    expected:
      /components\/Fixture\.tsx: direct YunQi client method access is forbidden/,
  });
});

test('rejects a client method capability passed under a generic prop name', async () => {
  await assertMutationRejected({
    source: `
      export function Fixture({ api }) {
        const current = api['getCurrent'];
        return current;
      }
    `,
    expected:
      /components\/Fixture\.tsx: direct YunQi client method access is forbidden/,
  });
});

for (const method of ['getCurrent', 'getYear', 'calculate']) {
  test(`rejects destructuring ${method} from a generic receiver in component source`, async () => {
    await assertMutationRejected({
      source: `
        export function Fixture({ api }) {
          const { ${method} } = api;
          return ${method};
        }
      `,
      expected:
        /components\/Fixture\.tsx: direct YunQi client method access is forbidden/,
    });
  });
}

for (const method of ['getCurrent', 'getYear', 'calculate']) {
  test(`rejects destructuring ${method} from component parameters`, async () => {
    await assertMutationRejected({
      source: `
        export function Fixture({ ${method} }) {
          return ${method};
        }
      `,
      expected:
        /components\/Fixture\.tsx: direct YunQi client method access is forbidden/,
    });
  });
}

for (const method of ['getCurrent', 'getYear', 'calculate']) {
  test(`rejects destructuring ${method} from arrow component parameters`, async () => {
    await assertMutationRejected({
      source: `
        export const Fixture = ({ ${method} }) => ${method};
      `,
      expected:
        /components\/Fixture\.tsx: direct YunQi client method access is forbidden/,
    });
  });
}

test('rejects an aliased client method from component parameters', async () => {
  await assertMutationRejected({
    source: `
      export function Fixture({ getCurrent: loadCurrent }) {
        return loadCurrent;
      }
    `,
    expected:
      /components\/Fixture\.tsx: direct YunQi client method access is forbidden/,
  });
});

test('rejects a client method from multiline component parameters', async () => {
  await assertMutationRejected({
    source: `
      export function Fixture({
        getCurrent,
      }) {
        return getCurrent;
      }
    `,
    expected:
      /components\/Fixture\.tsx: direct YunQi client method access is forbidden/,
  });
});

test('rejects an aliased client method from multiline arrow parameters', async () => {
  await assertMutationRejected({
    source: `
      export const Fixture = ({
        calculate: runCalculation,
      }) => runCalculation;
    `,
    expected:
      /components\/Fixture\.tsx: direct YunQi client method access is forbidden/,
  });
});

test('rejects a client method before an object default in component parameters', async () => {
  await assertMutationRejected({
    source: `
      export const Fixture = ({ getCurrent, style = {} }) => {
        return <main style={style}>{getCurrent}</main>;
      };
    `,
    expected:
      /components\/Fixture\.tsx: direct YunQi client method access is forbidden/,
  });
});

test('rejects a client method after an object default in component parameters', async () => {
  await assertMutationRejected({
    source: `
      export function Fixture({ style = {}, getYear }) {
        return <main style={style}>{getYear}</main>;
      }
    `,
    expected:
      /components\/Fixture\.tsx: direct YunQi client method access is forbidden/,
  });
});

test('rejects a client method beside an object default in local destructuring', async () => {
  await assertMutationRejected({
    source: `
      export function Fixture({ api }) {
        const { calculate, options = {} } = api;
        return <main>{calculate}{options}</main>;
      }
    `,
    expected:
      /components\/Fixture\.tsx: direct YunQi client method access is forbidden/,
  });
});

test('rejects a client method from generic function component parameters', async () => {
  await assertMutationRejected({
    source: `
      export function Fixture<T>({ getCurrent }: Props<T>) {
        return <main>{getCurrent}</main>;
      }
    `,
    expected:
      /components\/Fixture\.tsx: direct YunQi client method access is forbidden/,
  });
});

test('rejects a client method after a parameter comment', async () => {
  await assertMutationRejected({
    source: `
      export function Fixture(/* props */ { getCurrent }) {
        return <main>{getCurrent}</main>;
      }
    `,
    expected:
      /components\/Fixture\.tsx: direct YunQi client method access is forbidden/,
  });
});

test('rejects a client method after a generic function constraint', async () => {
  await assertMutationRejected({
    source: `
      export function Fixture<T extends () => void>(
        { getCurrent }: Props<T>,
      ) {
        return <main>{getCurrent}</main>;
      }
    `,
    expected:
      /components\/Fixture\.tsx: direct YunQi client method access is forbidden/,
  });
});

test('rejects a computed client method in component destructuring', async () => {
  await assertMutationRejected({
    source: `
      export function Fixture({ ['getCurrent']: loadCurrent }) {
        return <main>{loadCurrent}</main>;
      }
    `,
    expected:
      /components\/Fixture\.tsx: direct YunQi client method access is forbidden/,
  });
});

test('rejects a concatenated client method in component destructuring', async () => {
  await assertMutationRejected({
    source: `
      export function Fixture({ client }) {
        const {
          ['get' + 'Current']: loadCurrent,
        } = client;
        return <main>{loadCurrent}</main>;
      }
    `,
    expected:
      /components\/Fixture\.tsx: direct YunQi client method access is forbidden/,
  });
});

test('rejects a static template client method key', async () => {
  await assertMutationRejected({
    source: `
      export function Fixture({ client }) {
        return client[\`get\${'Current'}\`]();
      }
    `,
    expected:
      /components\/Fixture\.tsx: direct YunQi client method access is forbidden/,
  });
});

test('allows similarly named fields on ordinary DTO values', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath: 'components/Summary.ts',
    source: `
      export function summarize(result, dto) {
        const localTime = result.input.localTime;
        const { year, interval } = dto;
        return { localTime, year, interval };
      }
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('rejects a frozen DTO import in component source', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/components/DirectDtoView.tsx',
    source: `
      import type {
        YunQiCalculationDto,
      } from '@yunqi/contracts';
      export function DirectDtoView(
        props: { readonly value: YunQiCalculationDto },
      ) {
        return <main>{props.value.year}</main>;
      }
    `,
    expected:
      /features\/yunqi\/components\/DirectDtoView\.tsx: frozen DTO imports from @yunqi\/contracts are forbidden in component source/,
  });
});

test('rejects a contracts namespace import in component source', async () => {
  await assertMutationRejected({
    relativeSourcePath: 'components/ContractNamespace.ts',
    source: `
      import type * as Contracts from '@yunqi/contracts';
      export type Value = Contracts.YunQiTimeDto;
    `,
    expected:
      /components\/ContractNamespace\.ts: frozen DTO imports from @yunqi\/contracts are forbidden in component source/,
  });
});

test('rejects a frozen DTO import type query in component source', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/components/ImportTypeDtoView.tsx',
    source: `
      type Props = {
        readonly value:
          import('@yunqi/contracts').YunQiCalculationDto;
      };
      export function ImportTypeDtoView(props: Props) {
        return <main>{props.value.year}</main>;
      }
    `,
    expected:
      /features\/yunqi\/components\/ImportTypeDtoView\.tsx: frozen DTO imports from @yunqi\/contracts are forbidden in component source/,
  });
});

test('rejects a commented frozen DTO import type query', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/components/CommentedImportTypeDtoView.tsx',
    source: `
      type Props = {
        readonly value:
          import/* type */('@yunqi/contracts').YunQiCalculationDto;
      };
      export function CommentedImportTypeDtoView(props: Props) {
        return <main>{props.value.year}</main>;
      }
    `,
    expected:
      /features\/yunqi\/components\/CommentedImportTypeDtoView\.tsx: frozen DTO imports from @yunqi\/contracts are forbidden in component source/,
  });
});

test('rejects an escaped frozen DTO identifier import', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/components/EscapedDtoView.tsx',
    source: `
      import type {
        YunQiCalculation\\u0044to,
      } from '@yunqi/contracts';
      export type Props = {
        readonly value: YunQiCalculation\\u0044to;
      };
    `,
    expected:
      /features\/yunqi\/components\/EscapedDtoView\.tsx: frozen DTO imports from @yunqi\/contracts are forbidden in component source/,
  });
});

test('rejects an escaped frozen DTO import type query', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/components/EscapedImportTypeDtoView.tsx',
    source: `
      export type Props = {
        readonly value:
          import('@yunqi/contracts').YunQiCalculation\\u0044to;
      };
    `,
    expected:
      /features\/yunqi\/components\/EscapedImportTypeDtoView\.tsx: frozen DTO imports from @yunqi\/contracts are forbidden in component source/,
  });
});

test('rejects a default frozen DTO import', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/components/DefaultDtoView.tsx',
    source: `
      import type YunQiCalculationDto from '@yunqi/contracts';
      export type Props = {
        readonly value: YunQiCalculationDto;
      };
    `,
    expected:
      /features\/yunqi\/components\/DefaultDtoView\.tsx: frozen DTO imports from @yunqi\/contracts are forbidden in component source/,
  });
});

test('rejects a parenthesized indexed frozen DTO import type', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/components/ParenthesizedImportTypeDtoView.tsx',
    source: `
      export type Props =
        (import('@yunqi/contracts'))['YunQiCalculationDto'];
    `,
    expected:
      /features\/yunqi\/components\/ParenthesizedImportTypeDtoView\.tsx: frozen DTO imports from @yunqi\/contracts are forbidden in component source/,
  });
});

for (const [label, source, expected] of [
  [
    'React',
    "import type { ReactNode } from 'react';\nexport type Value = ReactNode;",
    /presentation\/mapper\.ts: React imports are forbidden in presentation mapper source/,
  ],
  [
    'TanStack Query',
    "import { queryOptions } from '@tanstack/react-query';\nexport { queryOptions };",
    /presentation\/mapper\.ts: TanStack Query imports are forbidden in presentation mapper source/,
  ],
  [
    'YunQi client',
    "import type { YunQiClient } from '@yunqi/client';\nexport type Value = YunQiClient;",
    /presentation\/mapper\.ts: @yunqi\/client imports are forbidden in presentation mapper source/,
  ],
  [
    'React Router',
    "import { useNavigate } from 'react-router-dom';\nexport { useNavigate };",
    /presentation\/mapper\.ts: React Router imports are forbidden in presentation mapper source/,
  ],
]) {
  test(`rejects ${label} dependency in presentation mapper source`, async () => {
    await assertMutationRejected({
      relativeSourcePath: 'features/yunqi/presentation/mapper.ts',
      source,
      expected,
    });
  });
}

test('rejects direct client capability access in presentation mapper source', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/mapper.ts',
    source: `
      export function map(client) {
        return client.getCurrent();
      }
    `,
    expected:
      /presentation\/mapper\.ts: client method access is forbidden in presentation mapper source/,
  });
});

test('does not apply component capability rules to test files', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath: 'components/Fixture.test.ts',
    source: `
      import { createYunQiClient } from '@yunqi/client';
      client.getCurrent?.();
      const { calculate } = client;
      export { createYunQiClient, calculate };
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('rejects a copied frozen DTO declaration', async () => {
  await assertMutationRejected({
    relativeSourcePath: 'models/copied-dto.ts',
    source: 'export interface YunQiTimeDto {}',
    expected:
      /models\/copied-dto\.ts: frozen DTO YunQiTimeDto must be imported from @yunqi\/contracts/,
  });
});

test('rejects AnnualStageRail props that replace the canonical timeline model', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/components/AnnualStageRail.tsx',
    source: `
      interface RenamedRailStageCollection {}
      export interface AnnualStageRailProps {
        readonly steps: RenamedRailStageCollection;
      }
      export function AnnualStageRail() { return null; }
    `,
    expected:
      /AnnualStageRail\.tsx: steps must consume CurrentSixQiStageTuple directly/,
  });
});

test('rejects component-side renumbering of a YunQi step index', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/components/AnnualStageRail.tsx',
    source: `
      import type { CurrentSixQiStageTuple } from '../presentation/view-model';
      export interface AnnualStageRailProps {
        readonly steps: CurrentSixQiStageTuple;
      }
      export function AnnualStageRail({ steps }: AnnualStageRailProps) {
        return steps.map((step) => <span>{step.index + 1}</span>);
      }
    `,
    expected:
      /AnnualStageRail\.tsx: stage ordinal arithmetic is forbidden/,
  });
});

test('rejects callback-position renumbering in AnnualStageRail', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/components/AnnualStageRail.tsx',
    source: `
      import type { CurrentSixQiStageTuple } from '../presentation/view-model';
      export interface AnnualStageRailProps {
        readonly steps: CurrentSixQiStageTuple;
      }
      export function AnnualStageRail({ steps }: AnnualStageRailProps) {
        return steps.map((step, index) => <span>{index + 1}</span>);
      }
    `,
    expected:
      /AnnualStageRail\.tsx: stage ordinal arithmetic is forbidden/,
  });
});

test('rejects aliased step-index renumbering in AnnualStageRail', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/components/AnnualStageRail.tsx',
    source: `
      import type { CurrentSixQiStageTuple } from '../presentation/view-model';
      export interface AnnualStageRailProps {
        readonly steps: CurrentSixQiStageTuple;
      }
      export function AnnualStageRail({ steps }: AnnualStageRailProps) {
        return steps.map((step) => {
          const position = step.index;
          return <span>{position + 1}</span>;
        });
      }
    `,
    expected:
      /AnnualStageRail\.tsx: stage ordinal arithmetic is forbidden/,
  });
});

test('allows unrelated index arithmetic outside AnnualStageRail', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath: 'components/Pagination.tsx',
    source: `
      export function Pagination({ pagination }) {
        return <span>{pagination.index + 1}</span>;
      }
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('rejects YunQiYearDto imports in annual component source', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/AnnualDtoView.tsx',
    source: `
      import type { YunQiYearDto } from '@yunqi/contracts';
      export function AnnualDtoView({ dto }: { dto: YunQiYearDto }) {
        return <span>{dto.year}</span>;
      }
    `,
    expected:
      /AnnualDtoView\.tsx: frozen DTO imports from @yunqi\/contracts are forbidden in component source/,
  });
});

test('rejects direct getYear capability access in annual component source', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/AnnualClientView.tsx',
    source: `
      export function AnnualClientView({ client }) {
        return <button onClick={() => client.getYear(2026)}>Load</button>;
      }
    `,
    expected:
      /AnnualClientView\.tsx: direct YunQi client method access is forbidden/,
  });
});

for (const identifier of ['currentStep', 'completed', 'upcoming']) {
  test(`rejects ${identifier} identifiers in annual component source`, async () => {
    await assertMutationRejected({
      relativeSourcePath:
        'features/yunqi/year-analysis/components/AnnualSemantics.tsx',
      source: `
        export function AnnualSemantics({ stages }) {
          const ${identifier} = stages[0];
          return <span>{${identifier}.name}</span>;
        }
      `,
      expected: new RegExp(
        `AnnualSemantics\\.tsx: annual component identifier ${identifier} is forbidden`,
      ),
    });
  });
}

for (const literal of [
  '当前',
  '已结束',
  '未开始',
  '吉凶',
  '诊断',
  '治疗',
]) {
  test(`rejects ${literal} user-facing copy in annual component source`, async () => {
    await assertMutationRejected({
      relativeSourcePath:
        'features/yunqi/year-analysis/components/AnnualCopy.tsx',
      source: `export function AnnualCopy() { return <p>${literal}</p>; }`,
      expected: new RegExp(
        `AnnualCopy\\.tsx: annual source-wide forbidden literal ${literal} is forbidden`,
      ),
    });
  });
}

test('rejects rebuilding annual stage index from callback position', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/AnnualStageList.tsx',
    source: `
      export function AnnualStageList({ stages }) {
        const rebuilt = stages.map((step, position) => ({
          ...step,
          index: position + 1,
        }));
        return rebuilt.map((stage) => <span key={stage.index}>{stage.name}</span>);
      }
    `,
    expected:
      /AnnualStageList\.tsx: annual stages\/steps\.map callback must be inline arrow with exactly one identifier parameter/,
  });
});

test('rejects aliased annual stage callback positions', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/AnnualStageList.tsx',
    source: `
      export function AnnualStageList({ stages }) {
        return stages.map((stage, position) => {
          const ordinal = position;
          return <span key={stage.index}>{ordinal + 1}</span>;
        });
      }
    `,
    expected:
      /AnnualStageList\.tsx: annual stages\/steps\.map callback must be inline arrow with exactly one identifier parameter/,
  });
});

test('rejects bracket-map annual stage callback positions', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/AnnualStageList.tsx',
    source: `
      export function AnnualStageList(props) {
        return props['stages']['map']((stage, position) => (
          <span key={stage.index}>{position + 1}</span>
        ));
      }
    `,
    expected:
      /AnnualStageList\.tsx: annual stages\/steps\.map callback must be inline arrow with exactly one identifier parameter/,
  });
});

test('rejects annual stage function callbacks with implicit arguments positions', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/AnnualStageList.tsx',
    source: `
      export function AnnualStageList({ stages }) {
        return stages.map(function (stage) {
          return <span key={stage.index}>{arguments[1] + 1}</span>;
        });
      }
    `,
    expected:
      /AnnualStageList\.tsx: annual stages\/steps\.map callback must be inline arrow with exactly one identifier parameter/,
  });
});

test('rejects annual stage rest-parameter callbacks', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/AnnualStageList.tsx',
    source: `
      export function AnnualStageList({ stages }) {
        return stages.map((...items) => (
          <span key={items[0].index}>{items[1] + 1}</span>
        ));
      }
    `,
    expected:
      /AnnualStageList\.tsx: annual stages\/steps\.map callback must be inline arrow with exactly one identifier parameter/,
  });
});

test('rejects selecting an annual stage by ordinal array position', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/AnnualSelection.tsx',
    source: `
      export function AnnualSelection({ stages, selectedStepIndex }) {
        const selected = stages[selectedStepIndex - 1];
        return <span>{selected.name}</span>;
      }
    `,
    expected:
      /AnnualSelection\.tsx: annual stage selection must match the API stage index/,
  });
});

for (const boundary of [1900, 1901, 2099, 2100]) {
  test(`rejects duplicated ${boundary} year boundary in YearSelector`, async () => {
    await assertMutationRejected({
      relativeSourcePath:
        'features/yunqi/year-analysis/components/YearSelector.tsx',
      source: `
        import { YUNQI_YEAR_OPTIONS } from '../../../../lib/yunqi-year-range';
        const copiedBoundary = ${boundary};
        export function YearSelector() {
          return <span>{YUNQI_YEAR_OPTIONS.length + copiedBoundary}</span>;
        }
      `,
      expected: new RegExp(
        `YearSelector\\.tsx: duplicated YunQi year boundary ${boundary} is forbidden`,
      ),
    });
  });
}

test('requires YearSelector to import the canonical year options', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/YearSelector.tsx',
    source: `
      const yearOptions = [2026];
      export function YearSelector() {
        return <span>{yearOptions.length}</span>;
      }
    `,
    expected:
      /YearSelector\.tsx: must import YUNQI_YEAR_OPTIONS from lib\/yunqi-year-range/,
  });
});

test('rejects array map in mapSixQiStageTuple', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step) { return step; }
      export function mapSixQiStageTuple(steps) {
        return steps.map(mapSixQiStage);
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStageTuple must use one six-item const destructure and six ordered direct mapSixQiStage calls/,
  });
});

test('rejects assigning mapped stage index from tuple position', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step, position) {
        return { ...step, index: position + 1 };
      }
      export function mapSixQiStageTuple(steps) {
        const [first] = steps;
        return [mapSixQiStage(first, 0)];
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStage must keep step\.index as the final unique static index/,
  });
});

for (const [label, source, expected] of [
  [
    'React Router',
    "import { useNavigate } from 'react-router-dom';\nexport { useNavigate };",
    /map-annual-yunqi\.ts: React Router imports are forbidden in presentation mapper source/,
  ],
  [
    'TanStack Query',
    "import { queryOptions } from '@tanstack/react-query';\nexport { queryOptions };",
    /map-annual-yunqi\.ts: TanStack Query imports are forbidden in presentation mapper source/,
  ],
]) {
  test(`rejects ${label} imports in the annual mapper`, async () => {
    await assertMutationRejected({
      relativeSourcePath:
        'features/yunqi/presentation/map-annual-yunqi.ts',
      source,
      expected,
    });
  });
}

test('allows current-view state semantics outside annual components', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath: 'features/yunqi/components/CurrentView.tsx',
    source: `
      export function CurrentView({ currentStep, completed, upcoming }) {
        return <p>当前 {currentStep.name} 已结束 {completed} 未开始 {upcoming}</p>;
      }
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('allows diagnosis and treatment wording in the global safety note', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath: 'app/App.tsx',
    source: `
      export function App() {
        return <p>本系统不提供自动诊断或治疗决策。</p>;
      }
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('allows unrelated pagination index arithmetic in annual components', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/Pagination.tsx',
    source: `
      export function Pagination({ pagination }) {
        return <span>{pagination.index + 1}</span>;
      }
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

for (const relativeSourcePath of [
  'features/yunqi/year-analysis/components/AnnualSemantics.test.tsx',
  'features/yunqi/year-analysis/components/AnnualSemantics.fixture.tsx',
  'features/yunqi/year-analysis/components/fixtures/AnnualSemantics.tsx',
]) {
  test(`excludes annual semantics in ${relativeSourcePath}`, async () => {
    const fixtureRoot = createFixture({
      relativeSourcePath,
      source: `
        export function AnnualSemantics({ currentStep, completed, upcoming }) {
          return <p>当前 {currentStep.name} 已结束 {completed} 未开始 {upcoming} 吉凶诊断治疗</p>;
        }
      `,
    });

    assert.deepEqual(
      await findWorkbenchGovernanceViolations(fixtureRoot),
      [],
    );
  });
}

test('review bypass: rejects rendered forbidden copy through const aliases', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/AliasedCopy.tsx',
    source: `
      export function AliasedCopy() {
        const copy = '诊断';
        const alias = copy;
        return <p>{alias}</p>;
      }
    `,
    expected:
      /AliasedCopy\.tsx: annual source-wide forbidden literal 诊断 is forbidden/,
  });
});

for (const [fragment, literal, source] of [
  [
    'head',
    '当前',
    [
      'export function TemplateCopy({ suffix }) {',
      '  const copy = `当前${suffix}`;',
      '  return <p>{copy}</p>;',
      '}',
    ].join('\n'),
  ],
  [
    'middle',
    '治疗',
    [
      'export function TemplateCopy({ prefix, suffix }) {',
      '  return <p>{`${prefix}治疗${suffix}`}</p>;',
      '}',
    ].join('\n'),
  ],
  [
    'tail',
    '吉凶',
    [
      'export function TemplateCopy({ prefix }) {',
      '  return <p>{`${prefix}吉凶`}</p>;',
      '}',
    ].join('\n'),
  ],
]) {
  test(`review bypass: rejects forbidden copy in template ${fragment}`, async () => {
    await assertMutationRejected({
      relativeSourcePath:
        'features/yunqi/year-analysis/components/TemplateCopy.tsx',
      source,
      expected: new RegExp(
        `TemplateCopy\\.tsx: annual source-wide forbidden literal ${literal} is forbidden`,
      ),
    });
  });
}

test('review bypass: rejects aliased forbidden copy passed to a custom JSX prop', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/CustomCopy.tsx',
    source: `
      function AnnualCard() { return null; }
      export function CustomCopy() {
        const copy = '已结束';
        return <AnnualCard caption={copy} />;
      }
    `,
    expected:
      /CustomCopy\.tsx: annual source-wide forbidden literal 已结束 is forbidden/,
  });
});

test('review round3 conservative: rejects forbidden literals anywhere in annual source', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/DebugButton.tsx',
    source: `
      export function DebugButton() {
        return <button onClick={() => console.debug('诊断治疗')}>Log</button>;
      }
    `,
    expected:
      /DebugButton\.tsx: annual source-wide forbidden literal 诊断 is forbidden/,
  });
});

test('review bypass: rejects a top-level named callback on stages.map', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/AliasedStages.tsx',
    source: `
      function rebuild(stage, position) {
        return { ...stage, index: position + 1 };
      }
      export function AliasedStages({ stages }) {
        const rebuilt = stages.map(rebuild);
        return rebuilt.map((stage) => <span>{stage.index}</span>);
      }
    `,
    expected:
      /AliasedStages\.tsx: annual stages\/steps\.map callback must be inline/,
  });
});

test('review bypass: rejects an aliased selectedStepIndex minus one expression', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/AliasedSelection.tsx',
    source: `
      export function AliasedSelection({ stages, selectedStepIndex }) {
        const chosen = selectedStepIndex - 1;
        const selected = stages[chosen];
        return <span>{selected.name}</span>;
      }
    `,
    expected:
      /AliasedSelection\.tsx: annual stage selection must match the API stage index/,
  });
});

test('review bypass: rejects parenthesized tuple map callees', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step) { return step; }
      export function mapSixQiStageTuple(steps) {
        return ((steps.map))(mapSixQiStage);
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStageTuple must use one six-item const destructure and six ordered direct mapSixQiStage calls/,
  });
});

test('review bypass: rejects statically concatenated tuple map access', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step) { return step; }
      export function mapSixQiStageTuple(steps) {
        return steps['m' + 'ap'](mapSixQiStage);
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStageTuple must use one six-item const destructure and six ordered direct mapSixQiStage calls/,
  });
});

for (const [form, declaration] of [
  [
    'arrow',
    `export const mapSixQiStageTuple = (steps) =>
      steps.map(mapSixQiStage);`,
  ],
  [
    'function expression',
    `export const mapSixQiStageTuple = function (steps) {
      return steps.map(mapSixQiStage);
    };`,
  ],
]) {
  test(`review bypass: rejects tuple map in a variable ${form}`, async () => {
    await assertMutationRejected({
      relativeSourcePath:
        'features/yunqi/presentation/map-yunqi-shared.ts',
      source: `
        function mapSixQiStage(step) { return step; }
        ${declaration}
      `,
      expected:
        /map-yunqi-shared\.ts: mapSixQiStageTuple must use one six-item const destructure and six ordered direct mapSixQiStage calls/,
    });
  });
}

test('review round3 canonical: rejects every nested tuple helper', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step) { return step; }
      export function mapSixQiStageTuple(steps) {
        function mapLabels(values) {
          return values.map((value) => value.label);
        }
        void mapLabels;
        const [first, second, third, fourth, fifth, sixth] = steps;
        return [first, second, third, fourth, fifth, sixth].mapSixQiStage;
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStageTuple must use one six-item const destructure and six ordered direct mapSixQiStage calls/,
  });
});

test('review bypass: rejects tuple position taint propagated through assignment', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step, position) {
        let mappedIndex = step.index;
        mappedIndex = position + 1;
        return { ...step, index: mappedIndex };
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStage must keep step\.index as the final unique static index/,
  });
});

test('review bypass: rejects tuple position taint propagated through destructuring', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step, position) {
        const [mappedIndex] = [position + 1];
        return { ...step, index: mappedIndex };
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStage must keep step\.index as the final unique static index/,
  });
});

test('review bypass: rejects tuple position captured by a closure', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step, position) {
        function rebuiltIndex() {
          return position + 1;
        }
        return { ...step, index: rebuiltIndex() };
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStage must keep step\.index as the final unique static index/,
  });
});

test('review bypass: rejects tuple position in an arrow mapSixQiStage', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      const mapSixQiStage = (step, position) => ({
        ...step,
        index: position + 1,
      });
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStage must keep step\.index as the final unique static index/,
  });
});

test('review round3 canonical: rejects an aliased mapSixQiStage index', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step, position) {
        const safeIndex = ((position) => position)(step.index);
        return { ...step, index: safeIndex };
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStage must keep step\.index as the final unique static index/,
  });
});

test('review allow: excludes annual semantics under __tests__ directories', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/__tests__/AnnualCopy.tsx',
    source: `
      export function AnnualCopy({ currentStep }) {
        return <p>当前 {currentStep.name} 诊断治疗</p>;
      }
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

for (const [label, source] of [
  [
    'type-only import',
    `
      import type { YUNQI_YEAR_OPTIONS } from '../../../../lib/yunqi-year-range';
      export function YearSelector() { return <span>{String(YUNQI_YEAR_OPTIONS)}</span>; }
    `,
  ],
  [
    'aliased import placeholder',
    `
      import { YUNQI_YEAR_OPTIONS as approvedOptions } from '../../../../lib/yunqi-year-range';
      export function YearSelector() { return <span>{approvedOptions.length}</span>; }
    `,
  ],
  [
    'approximate import path',
    `
      import { YUNQI_YEAR_OPTIONS } from '../../../../fake/lib/yunqi-year-range';
      export function YearSelector() { return <span>{YUNQI_YEAR_OPTIONS.length}</span>; }
    `,
  ],
]) {
  test(`review bypass: rejects YearSelector ${label}`, async () => {
    await assertMutationRejected({
      relativeSourcePath:
        'features/yunqi/year-analysis/components/YearSelector.tsx',
      source,
      expected:
        /YearSelector\.tsx: must import YUNQI_YEAR_OPTIONS from lib\/yunqi-year-range/,
    });
  });
}

test('review bypass: requires YearSelector to consume the imported binding', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/YearSelector.tsx',
    source: `
      import { YUNQI_YEAR_OPTIONS } from '../../../../lib/yunqi-year-range';
      const localOptions = [2026];
      export function YearSelector() {
        return <span>{localOptions.map(String)}</span>;
      }
    `,
    expected:
      /YearSelector\.tsx: must consume imported YUNQI_YEAR_OPTIONS/,
  });
});

test('review canonical: rejects a shadowed YearSelector options import', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/YearSelector.tsx',
    source: `
      import { YUNQI_YEAR_OPTIONS } from '../../../../lib/yunqi-year-range';
      export function YearSelector({ YUNQI_YEAR_OPTIONS }) {
        return (
          <select>
            {YUNQI_YEAR_OPTIONS.map((year) => (
              <option value={year}>{year}</option>
            ))}
          </select>
        );
      }
    `,
    expected:
      /YearSelector\.tsx: exported YearSelector must have exactly one return with the canonical YUNQI_YEAR_OPTIONS option map/,
  });
});

test('review bypass: rejects Array.from arithmetic reconstruction without boundary literals', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/YearSelector.tsx',
    source: `
      import { YUNQI_YEAR_OPTIONS } from '../../../../lib/yunqi-year-range';
      const firstYear = YUNQI_YEAR_OPTIONS[0];
      const rebuilt = Array.from(
        { length: YUNQI_YEAR_OPTIONS.length },
        (_, offset) => firstYear + offset,
      );
      export function YearSelector() {
        return <span>{rebuilt.map(String)}</span>;
      }
    `,
    expected:
      /YearSelector\.tsx: exported YearSelector must have exactly one return with the canonical YUNQI_YEAR_OPTIONS option map/,
  });
});

test('review round2 bypass: rejects forbidden copy in a local JSX object spread', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/SpreadCopy.tsx',
    source: `
      export function SpreadCopy() {
        const renderedProps = { title: '诊断' };
        return <section {...renderedProps} />;
      }
    `,
    expected:
      /SpreadCopy\.tsx: annual source-wide forbidden literal 诊断 is forbidden/,
  });
});

test('review round2 bypass: rejects forbidden copy in a conditional JSX spread', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/ConditionalSpreadCopy.tsx',
    source: `
      function AnnualCard() { return null; }
      export function ConditionalSpreadCopy({ detailed }) {
        const renderedProps = detailed
          ? { caption: '治疗' }
          : { caption: '理论说明' };
        return <AnnualCard {...renderedProps} />;
      }
    `,
    expected:
      /ConditionalSpreadCopy\.tsx: annual source-wide forbidden literal 治疗 is forbidden/,
  });
});

test('review round2 bypass: rejects tuple map returned through an invoked local helper', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step) { return step; }
      export function mapSixQiStageTuple(steps) {
        function buildTuple() {
          return steps.map(mapSixQiStage);
        }
        const result = buildTuple();
        return result;
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStageTuple must use one six-item const destructure and six ordered direct mapSixQiStage calls/,
  });
});

test('review round3 canonical: rejects an unused local tuple helper', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step) { return step; }
      export function mapSixQiStageTuple(steps) {
        function logLabels(values) {
          return values.map((value) => value.label);
        }
        void logLabels([{ label: '教学' }]);
        const [first, second, third, fourth, fifth, sixth] = steps;
        return [first, second, third, fourth, fifth, sixth];
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStageTuple must use one six-item const destructure and six ordered direct mapSixQiStage calls/,
  });
});

test('review round2 bypass: resolves an immutable const tuple map method key', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      const METHOD = 'ma' + 'p';
      function mapSixQiStage(step) { return step; }
      export function mapSixQiStageTuple(steps) {
        return steps[METHOD](mapSixQiStage);
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStageTuple must use one six-item const destructure and six ordered direct mapSixQiStage calls/,
  });
});

test('review round2 bypass: resolves an immutable const mapped index key', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      const INDEX = 'in' + 'dex';
      function mapSixQiStage(step, position) {
        return { ...step, [INDEX]: position + 1 };
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStage must keep step\.index as the final unique static index/,
  });
});

test('review round3 canonical: rejects a runtime tuple method key', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      const METHOD = getRuntimeMethod();
      function mapSixQiStage(step) { return step; }
      export function mapSixQiStageTuple(steps) {
        return steps[METHOD](mapSixQiStage);
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStageTuple must use one six-item const destructure and six ordered direct mapSixQiStage calls/,
  });
});

test('review canonical: rejects a nested named callback on stages.map', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/VarAnnualStages.tsx',
    source: `
      export function VarAnnualStages({ stages }) {
        function renderStage(stage, position) {
          return <span key={stage.index}>{position + 1}</span>;
        }
        return stages.map(renderStage);
      }
    `,
    expected:
      /VarAnnualStages\.tsx: annual stages\/steps\.map callback must be inline/,
  });
});

test('review round2 bypass: gives var mapped positions function scope', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step, position) {
        if (position >= 0) {
          var mappedIndex = position + 1;
        }
        return { ...step, index: mappedIndex };
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStage must keep step\.index as the final unique static index/,
  });
});

test('review round2 bypass: tracks a tainted object declaration destructuring property', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step, position) {
        const source = { value: position + 1, safe: step.index };
        const { value: mappedIndex } = source;
        return { ...step, index: mappedIndex };
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStage must keep step\.index as the final unique static index/,
  });
});

test('review round3 canonical: rejects object-destructured mapSixQiStage index', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step, position) {
        const source = { value: position + 1, safe: step.index };
        const { safe: mappedIndex } = source;
        return { ...step, index: mappedIndex };
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStage must keep step\.index as the final unique static index/,
  });
});

test('review round2 bypass: tracks a tainted object assignment destructuring property', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step, position) {
        let mappedIndex = step.index;
        ({ value: mappedIndex } = {
          value: position + 1,
          safe: step.index,
        });
        return { ...step, index: mappedIndex };
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStage must keep step\.index as the final unique static index/,
  });
});

test('review round3 canonical: rejects assigned mapSixQiStage index aliases', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step, position) {
        let mappedIndex = step.index;
        ({ safe: mappedIndex } = {
          value: position + 1,
          safe: step.index,
        });
        return { ...step, index: mappedIndex };
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStage must keep step\.index as the final unique static index/,
  });
});

test('review round3 canonical: rejects array-projected mapSixQiStage index aliases', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step, position) {
        let mappedIndex = step.index;
        [, mappedIndex] = [position + 1, step.index];
        return { ...step, index: mappedIndex };
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStage must keep step\.index as the final unique static index/,
  });
});

test('review round2 bypass: rejects a decoy canonical map disconnected from option children', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/YearSelector.tsx',
    source: `
      import { YUNQI_YEAR_OPTIONS } from '../../../../lib/yunqi-year-range';
      const localOptions = [2026];
      export function YearSelector() {
        return (
          <select>
            {YUNQI_YEAR_OPTIONS.map((year) => <span key={year} />)}
            {localOptions.map((year) => <option key={year}>{year}</option>)}
          </select>
        );
      }
    `,
    expected:
      /YearSelector\.tsx: exported YearSelector must have exactly one return with the canonical YUNQI_YEAR_OPTIONS option map/,
  });
});

test('review round2 allow: ignores unrelated Array.from when canonical option children are rendered', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/YearSelector.tsx',
    source: `
      import { YUNQI_YEAR_OPTIONS } from '../../../../lib/yunqi-year-range';
      const debugSamples = Array.from({ length: 2 }, (_, index) => index);
      void debugSamples;
      export function YearSelector() {
        return (
          <select>
            {YUNQI_YEAR_OPTIONS.map((year) => (
              <option key={year} value={year}>{year}</option>
            ))}
          </select>
        );
      }
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('review round3 conservative: rejects logging-only callback ordinal arithmetic', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/OrdinalDebug.tsx',
    source: `
      export function OrdinalDebug({ stages }) {
        return stages.map((stage, position) => {
          console.debug(position + 1);
          return <span key={stage.index}>{stage.index}</span>;
        });
      }
    `,
    expected:
      /OrdinalDebug\.tsx: annual stage index must preserve the API stage index/,
  });
});

test('review round3 canonical: rejects noncanonical mapSixQiStage property mutation', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step, position) {
        let mappedIndex = step.index;
        const result = { ...step, index: mappedIndex };
        mappedIndex = position + 1;
        return result;
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStage must keep step\.index as the final unique static index/,
  });
});

test('review round3 conservative: rejects forbidden copy in an unrendered local helper', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/HiddenCopy.tsx',
    source: `
      function hiddenCopy() {
        return '诊断';
      }
      export function HiddenCopy() {
        void hiddenCopy;
        return <p>理论说明</p>;
      }
    `,
    expected:
      /HiddenCopy\.tsx: annual source-wide forbidden literal 诊断 is forbidden/,
  });
});

test('review round3 conservative: rejects any plus-one inside a two-parameter map callback', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/NestedOrdinal.tsx',
    source: `
      export function NestedOrdinal({ stages }) {
        return stages.map((stage, position) => {
          const hiddenOrdinal = () => position + 1;
          void hiddenOrdinal;
          return <span key={stage.index}>{stage.index}</span>;
        });
      }
    `,
    expected:
      /NestedOrdinal\.tsx: annual stage index must preserve the API stage index/,
  });
});

test('review round3 conservative: rejects selected index minus one through Array.at', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/AtSelection.tsx',
    source: `
      export function AtSelection({ stages, selectedStepIndex }) {
        const selected = stages.at(selectedStepIndex - 1);
        return <span>{selected?.name}</span>;
      }
    `,
    expected:
      /AtSelection\.tsx: annual stage selection must match the API stage index/,
  });
});

test('review round3 canonical: requires both frozen mapper functions', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      export function mapLabels(values) {
        return values.map((value) => value.label);
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStageTuple must use one six-item const destructure and six ordered direct mapSixQiStage calls/,
  });
});

test('review round3 canonical: rejects explicit tuple mapping through a local helper', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step) {
        return { index: step.index };
      }
      export function mapSixQiStageTuple(steps) {
        const [first, second, third, fourth, fifth, sixth] = steps;
        const mapOne = (step) => mapSixQiStage(step);
        return [
          mapOne(first), mapOne(second), mapOne(third),
          mapOne(fourth), mapOne(fifth), mapOne(sixth),
        ];
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStageTuple must use one six-item const destructure and six ordered direct mapSixQiStage calls/,
  });
});

test('review round3 canonical: rejects tuple mapping through an object method', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step) {
        return { index: step.index };
      }
      export function mapSixQiStageTuple(steps) {
        const [first, second, third, fourth, fifth, sixth] = steps;
        const mapper = { run: mapSixQiStage };
        return [
          mapper.run(first), mapper.run(second), mapper.run(third),
          mapper.run(fourth), mapper.run(fifth), mapper.run(sixth),
        ];
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStageTuple must use one six-item const destructure and six ordered direct mapSixQiStage calls/,
  });
});

test('review round3 canonical: rejects an index object method in mapSixQiStage', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step) {
        return {
          index() { return step.index; },
        };
      }
      export function mapSixQiStageTuple(steps) {
        const [first, second, third, fourth, fifth, sixth] = steps;
        return [
          mapSixQiStage(first), mapSixQiStage(second), mapSixQiStage(third),
          mapSixQiStage(fourth), mapSixQiStage(fifth), mapSixQiStage(sixth),
        ];
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStage must keep step\.index as the final unique static index/,
  });
});

test('review round3 canonical: rejects YearSelector option content wrapped in markup', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/YearSelector.tsx',
    source: `
      import { YUNQI_YEAR_OPTIONS } from '../../../../lib/yunqi-year-range';
      export function YearSelector() {
        return (
          <select>
            {YUNQI_YEAR_OPTIONS.map((year) => (
              <option value={year}><strong>{year}</strong></option>
            ))}
          </select>
        );
      }
    `,
    expected:
      /YearSelector\.tsx: exported YearSelector must have exactly one return with the canonical YUNQI_YEAR_OPTIONS option map/,
  });
});

test('review round3 canonical: rejects aliased YearSelector option values and children', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/YearSelector.tsx',
    source: `
      import { YUNQI_YEAR_OPTIONS } from '../../../../lib/yunqi-year-range';
      export function YearSelector() {
        return (
          <select>
            {YUNQI_YEAR_OPTIONS.map((year) => {
              const renderedYear = year;
              return <option value={renderedYear}>{renderedYear}</option>;
            })}
          </select>
        );
      }
    `,
    expected:
      /YearSelector\.tsx: exported YearSelector must have exactly one return with the canonical YUNQI_YEAR_OPTIONS option map/,
  });
});

test('review round3 canonical: rejects aliased canonical option arrays', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/YearSelector.tsx',
    source: `
      import { YUNQI_YEAR_OPTIONS } from '../../../../lib/yunqi-year-range';
      export function YearSelector() {
        const options = YUNQI_YEAR_OPTIONS.map((year) => (
          <option value={year}>{year}</option>
        ));
        return <select>{options}</select>;
      }
    `,
    expected:
      /YearSelector\.tsx: exported YearSelector must have exactly one return with the canonical YUNQI_YEAR_OPTIONS option map/,
  });
});

test('review round3 canonical: rejects option callbacks without a direct item value', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/YearSelector.tsx',
    source: `
      import { YUNQI_YEAR_OPTIONS } from '../../../../lib/yunqi-year-range';
      export function YearSelector() {
        return (
          <select>
            {YUNQI_YEAR_OPTIONS.map((year) => <option>{year}</option>)}
          </select>
        );
      }
    `,
    expected:
      /YearSelector\.tsx: exported YearSelector must have exactly one return with the canonical YUNQI_YEAR_OPTIONS option map/,
  });
});

test('canonical review gap: rejects a post-index spread in mapSixQiStage', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step) {
        return { index: step.index, ...step };
      }
      export function mapSixQiStageTuple(steps) {
        const [first, second, third, fourth, fifth, sixth] = steps;
        return [
          mapSixQiStage(first), mapSixQiStage(second), mapSixQiStage(third),
          mapSixQiStage(fourth), mapSixQiStage(fifth), mapSixQiStage(sixth),
        ];
      }
    `,
    expected:
      /map-yunqi-shared\.ts: mapSixQiStage must keep step\.index as the final unique static index/,
  });
});

test('canonical review allow: permits a pre-index spread in mapSixQiStage', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath:
      'features/yunqi/presentation/map-yunqi-shared.ts',
    source: `
      function mapSixQiStage(step) {
        return { ...step, index: step.index };
      }
      export function mapSixQiStageTuple(steps) {
        const [first, second, third, fourth, fifth, sixth] = steps;
        return [
          mapSixQiStage(first), mapSixQiStage(second), mapSixQiStage(third),
          mapSixQiStage(fourth), mapSixQiStage(fifth), mapSixQiStage(sixth),
        ];
      }
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('canonical review gap: rejects a decoy YearSelector map and rebuilt returned options', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/YearSelector.tsx',
    source: `
      import { YUNQI_YEAR_OPTIONS } from '../../../../lib/yunqi-year-range';
      const localOptions = [2026];
      const decoy = (
        <select>
          {YUNQI_YEAR_OPTIONS.map((year) => (
            <option value={year}>{year}</option>
          ))}
        </select>
      );
      export function YearSelector() {
        const options = localOptions.map((year) => (
          <option value={year}>{year}</option>
        ));
        void decoy;
        return <select>{options}</select>;
      }
    `,
    expected:
      /YearSelector\.tsx: exported YearSelector must have exactly one return with the canonical YUNQI_YEAR_OPTIONS option map/,
  });
});

test('canonical review allow: accepts the canonical map in the exported YearSelector return', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/YearSelector.tsx',
    source: `
      import { YUNQI_YEAR_OPTIONS } from '../../../../lib/yunqi-year-range';
      const localOptions = [2026];
      const decoy = localOptions.map(String);
      export function YearSelector() {
        void decoy;
        return (
          <label>
            <select>
              {YUNQI_YEAR_OPTIONS.map((year) => (
                <option value={year}>{year}</option>
              ))}
            </select>
          </label>
        );
      }
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('canonical review gap: rejects inline stage and selected index arithmetic together', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/CombinedOrdinal.tsx',
    source: `
      export function CombinedOrdinal({ stages, selectedStepIndex }) {
        const selectedOrdinal = selectedStepIndex - 1;
        void selectedOrdinal;
        return (
          <section>
            {stages.map((stage, position) => (
              <span key={stage.index}>{position + 1}</span>
            ))}
          </section>
        );
      }
    `,
  });
  const violations = await findWorkbenchGovernanceViolations(fixtureRoot);

  assert.ok(
    violations.some((violation) =>
      /CombinedOrdinal\.tsx: annual stage index must preserve the API stage index/.test(
        violation,
      ),
    ),
    violations.join('\n'),
  );
  assert.ok(
    violations.some((violation) =>
      /CombinedOrdinal\.tsx: annual stage selection must match the API stage index/.test(
        violation,
      ),
    ),
    violations.join('\n'),
  );
});

test('canonical review allow: permits unrelated page ordinals in annual source', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/PagedNotes.tsx',
    source: `
      export function PagedNotes({ pages, currentPage }) {
        const labels = pages.map(
          (page, position) => position + 1 + page.length,
        );
        return <span>{labels[pages[currentPage - 1]]}</span>;
      }
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('canonical review gap: rejects composed Chinese and English annual literals', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/ComposedCopy.tsx',
    source: `
      export function ComposedCopy() {
        const chinese = '诊' + '断';
        const english = \`CuRrEnT COMPLETED UpCoMiNg diagnosis TrEaTmEnT\`;
        return <span>{chinese}{english}</span>;
      }
    `,
  });
  const violations = await findWorkbenchGovernanceViolations(fixtureRoot);

  assert.ok(
    violations.some((violation) =>
      /ComposedCopy\.tsx: annual source-wide forbidden literal 诊断/.test(
        violation,
      ),
    ),
    violations.join('\n'),
  );
  for (const literal of [
    'current',
    'completed',
    'upcoming',
    'diagnosis',
    'treatment',
  ]) {
    assert.ok(
      violations.some((violation) =>
        new RegExp(
          `ComposedCopy\\.tsx: annual source-wide forbidden literal ${literal}`,
          'i',
        ).test(violation),
      ),
      violations.join('\n'),
    );
  }
});

test('canonical review allow: permits unrelated static annual copy', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/TheoryCopy.tsx',
    source: `
      export function TheoryCopy() {
        const copy = '理论' + '说明';
        return <span>{copy}</span>;
      }
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('final canonical gap: rejects an extra return inside exported YearSelector', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/YearSelector.tsx',
    source: `
      import { YUNQI_YEAR_OPTIONS } from '../../../../lib/yunqi-year-range';
      export function YearSelector() {
        if (false) return null;
        return (
          <select>
            {YUNQI_YEAR_OPTIONS.map((year) => (
              <option value={year}>{year}</option>
            ))}
          </select>
        );
      }
    `,
    expected:
      /YearSelector\.tsx: exported YearSelector must have exactly one return with the canonical YUNQI_YEAR_OPTIONS option map/,
  });
});

test('final canonical allow: ignores returns in nested YearSelector helpers', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath:
      'features/yunqi/year-analysis/components/YearSelector.tsx',
    source: `
      import { YUNQI_YEAR_OPTIONS } from '../../../../lib/yunqi-year-range';
      export function YearSelector() {
        const helpers = {
          unused() { return null; },
        };
        void helpers;
        return (
          <select>
            {YUNQI_YEAR_OPTIONS.map((year) => (
              <option value={year}>{year}</option>
            ))}
          </select>
        );
      }
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

for (const [form, source] of [
  [
    'call after declaration',
    `
      function renderStage(stage) {
        return <span key={stage.index}>{stage.index}</span>;
      }
      export function NamedStageList({ stages }) {
        return <section>{stages.map(renderStage)}</section>;
      }
    `,
  ],
  [
    'hoisted declaration after call',
    `
      export function NamedStageList({ stages }) {
        return <section>{stages.map(renderStage)}</section>;
      }
      function renderStage(stage) {
        return <span key={stage.index}>{stage.index}</span>;
      }
    `,
  ],
  [
    'shadowed local callback',
    `
      function renderStage(stage) {
        return <span>{stage.name}</span>;
      }
      export function NamedStageList({ stages }) {
        const renderStage = (stage) => (
          <span key={stage.index}>{stage.index}</span>
        );
        return <section>{stages.map(renderStage)}</section>;
      }
    `,
  ],
]) {
  test(`final canonical gap: rejects named stages.map callback (${form})`, async () => {
    await assertMutationRejected({
      relativeSourcePath:
        'features/yunqi/year-analysis/components/NamedStageList.tsx',
      source,
      expected:
        /NamedStageList\.tsx: annual stages\/steps\.map callback must be inline/,
    });
  });
}

for (const [form, extraProperty] of [
  ['duplicate string index', "'index': step.index"],
  ['computed overwrite', '[runtimeKey]: step.index'],
]) {
  test(`final canonical regression: rejects ${form} in a production-like stage mapper`, async () => {
    await assertMutationRejected({
      relativeSourcePath:
        'features/yunqi/presentation/map-yunqi-shared.ts',
      source: `
        const runtimeKey = 'index';
        function mapSixQiStage(step) {
          return {
            name: step.name,
            index: step.index,
            ${extraProperty},
          };
        }
        export function mapSixQiStageTuple(steps) {
          const [first, second, third, fourth, fifth, sixth] = steps;
          return [
            mapSixQiStage(first), mapSixQiStage(second), mapSixQiStage(third),
            mapSixQiStage(fourth), mapSixQiStage(fifth), mapSixQiStage(sixth),
          ];
        }
      `,
      expected:
        /map-yunqi-shared\.ts: mapSixQiStage must keep step\.index as the final unique static index/,
    });
  });
}

test('rejects a default-exported copied frozen DTO declaration', async () => {
  await assertMutationRejected({
    relativeSourcePath: 'models/default-copied-dto.ts',
    source: 'export default interface YunQiTimeDto {}',
    expected:
      /models\/default-copied-dto\.ts: frozen DTO YunQiTimeDto must be imported from @yunqi\/contracts/,
  });
});

test('rejects direct client capability access in feature page source', async () => {
  await assertMutationRejected({
    relativeSourcePath: 'features/inquiry/pages/ClientPage.tsx',
    source: `
      import { yunqiClient } from '@yunqi/client';
      export function ClientPage() {
        void yunqiClient.getCurrent();
        return <main />;
      }
    `,
    expected:
      /features\/inquiry\/pages\/ClientPage\.tsx: direct YunQi client method access is forbidden/,
  });
});

for (const [fileName, interfaceName, source] of [
  [
    'patient-context.ts',
    'PatientContextModel',
    `export interface PatientContextModel {
      readonly id: string;
      readonly displayName?: string;
      readonly metadata?: Record<string, unknown>;
    }`,
  ],
  [
    'inquiry-context.ts',
    'InquiryContextModel',
    `export interface InquiryContextModel {
      readonly id: string;
      readonly patientId: string;
      readonly status?: 'draft' | 'completed';
    }`,
  ],
  [
    'observation-context.ts',
    'ObservationContextModel',
    `export interface ObservationContextModel {
      readonly id: string;
      readonly inquiryId: string;
      readonly category?: string;
      readonly recordedValue?: unknown;
      readonly recordedAt?: string;
    }`,
  ],
  [
    'permission-context.ts',
    'PermissionContextModel',
    `export interface PermissionContextModel {
      readonly actorId: string;
      readonly role: 'doctor';
    }`,
  ],
  [
    'audit-context.ts',
    'AuditContextModel',
    `export interface AuditContextModel {
      readonly actorId: string;
      readonly action: string;
      readonly timestamp: string;
      readonly targetId?: string;
      readonly diagnosis?: string;
    }`,
  ],
]) {
  test(`rejects shape drift in ${interfaceName}`, async () => {
    const fixtureRoot = createInquiryModelFixture({
      [fileName]: source,
    });
    const violations = await findWorkbenchGovernanceViolations(fixtureRoot);

    assert.ok(
      violations.some((violation) =>
        new RegExp(
          `features/inquiry/models/${fileName}: ${interfaceName} must match the frozen Phase3-C4 interface`,
        ).test(violation),
      ),
      `Expected ${interfaceName} drift rejection, received:\n${violations.join('\n')}`,
    );
  });
}

test('rejects mutable Context Model fields', async () => {
  const fixtureRoot = createInquiryModelFixture({
    'patient-context.ts': `
      export interface PatientContextModel {
        id: string;
        readonly displayName?: string;
      }
    `,
  });
  const violations = await findWorkbenchGovernanceViolations(fixtureRoot);

  assert.ok(
    violations.some((violation) =>
      /patient-context\.ts: PatientContextModel must match the frozen Phase3-C4 interface/.test(
        violation,
      ),
    ),
    violations.join('\n'),
  );
});

test('allows the exact internal inquiry Context Models', async () => {
  const fixtureRoot = createInquiryModelFixture();

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('rejects runtime exports from the internal inquiry model index', async () => {
  const fixtureRoot = createInquiryModelFixture({
    'index.ts': `
      export { AuditContextModel } from './audit-context';
      export type { InquiryContextModel } from './inquiry-context';
      export type { ObservationContextModel } from './observation-context';
      export type { PatientContextModel } from './patient-context';
      export type { PermissionContextModel } from './permission-context';
    `,
  });
  const violations = await findWorkbenchGovernanceViolations(fixtureRoot);

  assert.ok(
    violations.some((violation) =>
      /features\/inquiry\/models\/index\.ts: inquiry model index must contain only the frozen type-only exports/.test(
        violation,
      ),
    ),
    violations.join('\n'),
  );
});

test('rejects a feature-root Context Model barrel', async () => {
  await assertMutationRejected({
    relativeSourcePath: 'features/inquiry/index.ts',
    source: "export type { PatientContextModel } from './models';",
    expected:
      /features\/inquiry\/index\.ts: inquiry Context Models must not be exported from a feature-root barrel/,
  });
});

for (const responsibility of ['pages', 'components']) {
  test(`rejects Context Model imports in production inquiry ${responsibility}`, async () => {
    await assertMutationRejected({
      relativeSourcePath: `features/inquiry/${responsibility}/ModelView.tsx`,
      source: `
        import type { PatientContextModel } from '../models';
        export function ModelView({ patient }: { patient: PatientContextModel }) {
          return <p>{patient.id}</p>;
        }
      `,
      expected: new RegExp(
        `features/inquiry/${responsibility}/ModelView\\.tsx: inquiry Context Model imports are forbidden in Phase3-C4 presentation source`,
      ),
    });
  });
}

test('allows an unrelated namespace import in inquiry presentation source', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath: 'features/inquiry/pages/ReactNamespacePage.tsx',
    source: `
      import * as React from 'react';
      export function ReactNamespacePage() {
        return <p>{React.version}</p>;
      }
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('rejects an inquiry Context Model import-type query in presentation source', async () => {
  await assertMutationRejected({
    relativeSourcePath: 'features/inquiry/pages/ImportTypePage.tsx',
    source: `
      type Patient = import('../models').PatientContextModel;
      export function ImportTypePage({ patient }: { patient: Patient }) {
        return <p>{patient.id}</p>;
      }
    `,
    expected:
      /ImportTypePage\.tsx: inquiry Context Model imports are forbidden in Phase3-C4 presentation source/,
  });
});

test('rejects a dynamic import of inquiry Context Models in presentation source', async () => {
  await assertMutationRejected({
    relativeSourcePath: 'features/inquiry/pages/DynamicModelPage.tsx',
    source: `
      export function DynamicModelPage() {
        void import('../models');
        return <p>信息记录</p>;
      }
    `,
    expected:
      /DynamicModelPage\.tsx: inquiry Context Model imports are forbidden in Phase3-C4 presentation source/,
  });
});

test('rejects a namespace import from inquiry models in presentation source', async () => {
  await assertMutationRejected({
    relativeSourcePath: 'features/inquiry/pages/ModelNamespacePage.tsx',
    source: `
      import type * as InquiryModels from '../models';
      export function ModelNamespacePage({ patient }: { patient: InquiryModels.PatientContextModel }) {
        return <p>{patient.id}</p>;
      }
    `,
    expected:
      /ModelNamespacePage\.tsx: inquiry Context Model imports are forbidden in Phase3-C4 presentation source/,
  });
});

test('rejects an inquiry model re-export outside the approved model index', async () => {
  await assertMutationRejected({
    relativeSourcePath: 'features/inquiry/context.ts',
    source: "export type { PatientContextModel } from './models';",
    expected:
      /features\/inquiry\/context\.ts: inquiry Context Models may only be re-exported by features\/inquiry\/models\/index\.ts/,
  });
});

test('rejects an inquiry model re-export outside the inquiry feature', async () => {
  await assertMutationRejected({
    relativeSourcePath: 'lib/inquiry-types.ts',
    source:
      "export type { PatientContextModel } from '../features/inquiry/models';",
    expected:
      /src\/lib\/inquiry-types\.ts: inquiry Context Models may only be re-exported by features\/inquiry\/models\/index\.ts/,
  });
});

test('rejects an inquiry feature-root TSX model barrel', async () => {
  await assertMutationRejected({
    relativeSourcePath: 'features/inquiry/index.tsx',
    source: "export type { PatientContextModel } from './models';",
    expected:
      /features\/inquiry\/index\.tsx: inquiry Context Models must not be exported from a feature-root barrel/,
  });
});

test('rejects an aliased import-type export from the inquiry feature root', async () => {
  await assertMutationRejected({
    relativeSourcePath: 'features/inquiry/index.ts',
    source:
      "export type Patient = import('./models').PatientContextModel;",
    expected:
      /features\/inquiry\/index\.ts: inquiry Context Models must not be exported from a feature-root barrel/,
  });
});

for (const [label, source, literal] of [
  ['JSX text', 'export function Copy() { return <p>诊断</p>; }', '诊断'],
  [
    'visible attribute',
    'export function Copy() { return <section aria-label="治疗" />; }',
    '治疗',
  ],
  [
    'static JSX expression',
    "export function Copy() { return <p>{'处方'}</p>; }",
    '处方',
  ],
]) {
  test(`rejects medical-decision copy in inquiry ${label}`, async () => {
    await assertMutationRejected({
      relativeSourcePath: 'features/inquiry/pages/Copy.tsx',
      source,
      expected: new RegExp(
        `features/inquiry/pages/Copy\\.tsx: inquiry user-visible medical-decision literal ${literal} is forbidden`,
      ),
    });
  });
}

test('rejects medical-decision copy rendered through an immutable alias', async () => {
  await assertMutationRejected({
    relativeSourcePath: 'features/inquiry/pages/AliasedCopy.tsx',
    source: `
      const copy = '诊断';
      export function AliasedCopy() { return <p>{copy}</p>; }
    `,
    expected:
      /AliasedCopy\.tsx: inquiry user-visible medical-decision literal 诊断 is forbidden/,
  });
});

test('rejects visible medical-decision attributes through an immutable alias', async () => {
  await assertMutationRejected({
    relativeSourcePath: 'features/inquiry/pages/AliasedAttribute.tsx',
    source: `
      const copy = '治疗';
      export function AliasedAttribute() { return <section title={copy} />; }
    `,
    expected:
      /AliasedAttribute\.tsx: inquiry user-visible medical-decision literal 治疗 is forbidden/,
  });
});

test('rejects medical-decision copy rendered through an immutable object member', async () => {
  await assertMutationRejected({
    relativeSourcePath: 'features/inquiry/pages/ObjectCopy.tsx',
    source: `
      const copy = { label: '诊断' } as const;
      export function ObjectCopy() { return <p>{copy.label}</p>; }
    `,
    expected:
      /ObjectCopy\.tsx: inquiry user-visible medical-decision literal 诊断 is forbidden/,
  });
});

for (const literal of ['方剂', '中药', '剂量', '疗程', '治法']) {
  test(`rejects additional treatment-boundary copy ${literal}`, async () => {
    await assertMutationRejected({
      relativeSourcePath: 'features/inquiry/pages/TreatmentCopy.tsx',
      source: `export function TreatmentCopy() { return <p>${literal}</p>; }`,
      expected: new RegExp(
        `TreatmentCopy\\.tsx: inquiry user-visible medical-decision literal ${literal} is forbidden`,
      ),
    });
  });
}

test('allows a non-rendered medical term string in ordinary source', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath: 'features/inquiry/pages/InternalTerm.tsx',
    source: `
      const internalSafetyTerm = '诊断';
      export function InternalTerm() {
        void internalSafetyTerm;
        return <p>信息记录</p>;
      }
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('allows a rendered value that shadows a medical const through props', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath: 'features/inquiry/pages/ShadowedCopy.tsx',
    source: `
      const copy = '诊断';
      export function ShadowedCopy({ copy }: { copy: string }) {
        return <p>{copy}</p>;
      }
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('allows a concise arrow parameter that shadows a medical const', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath: 'features/inquiry/pages/ArrowCopy.tsx',
    source: `
      const copy = '诊断';
      export const ArrowCopy = (copy: string) => <p>{copy}</p>;
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('allows medical-looking ordinary identifiers outside user-visible copy', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath: 'features/inquiry/pages/NeutralPage.tsx',
    source: `
      const medicalRecommendationPolicy = true;
      export function NeutralPage() {
        void medicalRecommendationPolicy;
        return <p>信息记录</p>;
      }
    `,
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('does not scan inquiry tests for user-visible medical-decision copy', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath: 'features/inquiry/pages/Copy.test.tsx',
    source: 'export function Copy() { return <p>诊断治疗</p>; }',
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

for (const relativeSourcePath of [
  'features/inquiry/pages/Copy.fixture.tsx',
  'features/inquiry/pages/fixtures/Copy.tsx',
]) {
  test(`does not scan inquiry fixture ${relativeSourcePath}`, async () => {
    const fixtureRoot = createFixture({
      relativeSourcePath,
      source: 'export function Copy() { return <p>诊断治疗</p>; }',
    });

    assert.deepEqual(
      await findWorkbenchGovernanceViolations(fixtureRoot),
      [],
    );
  });
}

for (const [identifier, expectedText] of [
  ['Date', 'time-analysis business time API is forbidden: Date'],
  [
    'Temporal',
    'time-analysis business time API is forbidden: Temporal',
  ],
  ['Intl', 'time-analysis business time API is forbidden: Intl'],
]) {
  test(
    'rejects ' + identifier + ' in specified-time production source',
    async () => {
      await assertMutationRejected({
        relativeSourcePath:
          'features/yunqi/time-analysis/time-input.ts',
        source:
          'export function TimeInput() { return new ' +
          identifier +
          '(); }',
        expected: new RegExp(
          'time-input\\.ts: ' + expectedText,
        ),
      });
    },
  );
}

test('rejects IANA time-zone literals in specified-time production source', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/time-analysis/time-input.ts',
    source: "const timeZone = 'Asia/Shanghai'; void timeZone;",
    expected:
      /time-input\.ts: time-analysis forbidden literal is present: Asia\/Shanghai/,
  });
});

test('rejects epoch display in specified-time production components', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/time-analysis/components/Epoch.tsx',
    source:
      'export function Epoch({ value }) { return <span>{value.epochMilliseconds}</span>; }',
    expected:
      /Epoch\.tsx: time-analysis epochMilliseconds display is forbidden/,
  });
});

for (const identifier of [
  'currentStep',
  'current',
  'completed',
  'upcoming',
]) {
  test(
    'rejects ' + identifier + ' stage semantics in specified-time source',
    async () => {
      await assertMutationRejected({
        relativeSourcePath:
          'features/yunqi/time-analysis/components/Stage.tsx',
        source:
          'export function Stage(props) { return <p>{props.' +
          identifier +
          '}</p>; }',
        expected: new RegExp(
          'Stage\\.tsx: time-analysis current-stage semantics are forbidden: ' +
            identifier,
        ),
      });
    },
  );
}

test('allows React ref.current in specified-time UI through the imported hook or its alias', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath: 'features/yunqi/time-analysis/components/Stage.tsx',
    source: `
      import { useRef, useRef as track } from 'react';
      export function Stage() {
        const lock = useRef(false), motion = track('full');
        lock.current = true;
        return <p>{motion.current}</p>;
      }
    `,
  });
  assert.deepEqual(await findWorkbenchGovernanceViolations(fixtureRoot), []);
});

for (const [description, source] of [
  ['shadowed ref variable', `import { useRef } from 'react';
    const slot = useRef(false);
    function stage(slot) { return slot.current; }`],
  ['shadowed hook alias', `import { useRef as track } from 'react';
    function stage(track) { const slot = track(); return slot.current; }`],
  ['local factory', 'function useRef() { return {}; } const slot = useRef(); slot.current;'],
  ['other module', "import { useRef } from './factory'; const slot = useRef(); slot.current;"],
  ['mutable receiver', "import { useRef } from 'react'; let slot = useRef(); slot = stage; slot.current;"],
  ['stage value stored in a ref', "import { useRef } from 'react'; const slot = useRef(stage); slot.current.current;"],
]) {
  test('rejects specified-time stage semantics on a ' + description, async () => {
    await assertMutationRejected({
      relativeSourcePath: 'features/yunqi/time-analysis/components/Stage.tsx',
      source,
      expected: /Stage\.tsx: time-analysis current-stage semantics are forbidden: current/,
    });
  });
}

test('rejects forbidden medical-decision copy in specified-time UI', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/time-analysis/components/MedicalCopy.tsx',
    source: 'export function MedicalCopy() { return <p>诊断</p>; }',
    expected:
      /MedicalCopy\.tsx: time-analysis user-visible medical-decision literal 诊断 is forbidden/,
  });
});

test('rejects forbidden members in the selected-time ViewModel', async () => {
  await assertMutationRejected({
    relativeSourcePath:
      'features/yunqi/presentation/view-model.ts',
    source:
      'export interface TimeAnalysisYunQiViewModel { readonly currentStep: unknown; }',
    expected:
      /view-model\.ts: TimeAnalysisYunQiViewModel must not contain currentStep/,
  });
});

test('allows the selected-time mapper to read the frozen API currentStep', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath:
      'features/yunqi/presentation/map-time-analysis-yunqi.ts',
    source:
      'export function map(dto) { return dto.currentStep.index; }',
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('allows neutral specified-time copy and excludes its tests', async () => {
  const fixtureRoot = createFixture({
    relativeSourcePath:
      'features/yunqi/time-analysis/components/Neutral.test.tsx',
    source:
      'export function Neutral() { return <p>规则结果核对</p>; }',
  });

  assert.deepEqual(
    await findWorkbenchGovernanceViolations(fixtureRoot),
    [],
  );
});

test('CLI exits non-zero and prints every path-qualified violation', () => {
  const fixtureRoot = createFixture({
    optionalDependencies: { axios: '1.0.0' },
    peerDependencies: { 'unlisted-router': '1.0.0' },
  });
  const result = spawnSync(
    process.execPath,
    [checker, '--root', fixtureRoot],
    { encoding: 'utf8' },
  );
  const output = result.stderr.trim().split(/\r?\n/);

  assert.equal(result.status, 1);
  assert.equal(output.length, 2, result.stderr);
  assert.ok(
    output.every((line) =>
      line.startsWith('apps/yunqi-workbench/package.json:'),
    ),
    result.stderr,
  );
  assert.match(result.stderr, /optionalDependencies/);
  assert.match(result.stderr, /peerDependencies/);
});

const ENTRY = '<script type="module" src="/src/main.tsx"></script>';
for (const [name, indexHtml] of [
  ['Google Fonts stylesheet link', `<html lang="zh-CN"><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+SC"></head><body>${ENTRY}</body></html>`],
  ['protocol-relative font preload', `<html lang="zh-CN"><head><link rel="preload" as="font" href="//cdn.example.org/a.woff2"></head><body>${ENTRY}</body></html>`],
  ['remote image', `<html lang="zh-CN"><body><img src='http://cdn.example.org/logo.png'>${ENTRY}</body></html>`],
  ['inline style importing a remote stylesheet', `<html lang="zh-CN"><head><style>@import "https://fonts.googleapis.com/css2";</style></head><body>${ENTRY}</body></html>`],
]) {
  test(`rejects remote resource in index.html: ${name}`, async () => {
    const fixture = createFixture({ indexHtml });
    const violations = await findWorkbenchGovernanceViolations(fixture);
    assert.ok(violations.some((v) => /index\.html: remote/.test(v)), violations.join('\n'));
  });
}

for (const [name, css] of [
  ['@import url()', "@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+SC');"],
  ['bare @import string', '@import "//cdn.example.org/reset.css";'],
  ['remote font-face src', '@font-face { font-family: X; src: url(https://cdn.example.org/x.woff2) format("woff2"); }'],
  ['remote background image', '.brand { background: URL( "http://cdn.example.org/a.png" ); }'],
]) {
  test(`rejects remote resource in stylesheet: ${name}`, async () => {
    const fixture = createFixture();
    writeFixtureFile(fixture, 'apps/yunqi-workbench/src/styles/tokens.css', css);
    const violations = await findWorkbenchGovernanceViolations(fixture);
    assert.ok(violations.some((v) => /src\/styles\/tokens\.css: remote stylesheet/.test(v)), violations.join('\n'));
  });
}

test('rejects remote resource in a public stylesheet', async () => {
  const fixture = createFixture();
  writeFixtureFile(fixture, 'apps/yunqi-workbench/public/fonts/fonts.css', '@font-face { src: url(//cdn.example.org/x.woff2); }');
  const violations = await findWorkbenchGovernanceViolations(fixture);
  assert.ok(violations.some((v) => /public\/fonts\/fonts\.css: remote stylesheet/.test(v)), violations.join('\n'));
});

test('accepts locally shipped fonts, preload, data URIs and commented-out remote references', async () => {
  const fixture = createFixture({
    indexHtml: `<html lang="zh-CN"><head><!-- <link href="https://fonts.googleapis.com/css2"> --><link rel="preload" href="/fonts/YunQiUISans-VF.woff2" as="font" type="font/woff2" crossorigin><link rel="icon" href="./favicon.svg"></head><body><a href="https://example.org/standard">标准原文</a>${ENTRY}</body></html>`,
  });
  writeFixtureFile(fixture, 'apps/yunqi-workbench/src/styles/fonts.css', [
    '/* Formerly: @import url("https://fonts.googleapis.com/css2"); */',
    '@font-face { font-family: "Noto Sans SC"; src: url("/fonts/YunQiUISans-VF.woff2") format("woff2"); font-weight: 400 700; font-display: swap; }',
    '@font-face { font-family: "Noto Serif SC"; src: url(./fonts/NotoSerifSC-VF.woff2) format("woff2"); }',
    '.mark { background: url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27/%3E"); }',
  ].join('\n'));
  const violations = await findWorkbenchGovernanceViolations(fixture);
  assert.deepEqual(violations.filter((v) => /remote/.test(v)), []);
});
