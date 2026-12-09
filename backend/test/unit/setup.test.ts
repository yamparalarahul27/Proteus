import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const checker = fileURLToPath(new URL('../../scripts/check-no-skips.mjs', import.meta.url));
const fixtures = new URL('../fixtures/', import.meta.url);

it.each([
  { name: 'skipped', exitCode: 1, diagnostic: /1 skipped/ },
  { name: 'todo', exitCode: 1, diagnostic: /1 todo/ },
  { name: 'clean', exitCode: 0, diagnostic: /^$/ },
])('SETUP-001 reports $name tests with exit $exitCode', ({ name, exitCode, diagnostic }) => {
  const report = fileURLToPath(new URL(`vitest-${name}.json`, fixtures));
  const result = spawnSync(process.execPath, [checker, report], { encoding: 'utf8' });

  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(exitCode);
  expect(result.stderr).toMatch(diagnostic);
});
