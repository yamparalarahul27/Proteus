import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const defaultReports = ['unit', 'integration'].map((project) =>
  fileURLToPath(new URL(`../.reports/${project}.json`, import.meta.url)),
);
const reportPaths = process.argv.length > 2 ? process.argv.slice(2) : defaultReports;

for (const path of reportPaths) {
  try {
    const { numPendingTests, numTodoTests } = JSON.parse(readFileSync(path, 'utf8'));
    const validCounts = [numPendingTests, numTodoTests].every(
      (count) => Number.isSafeInteger(count) && count >= 0,
    );
    if (!validCounts) {
      throw new Error('Missing or invalid test counts');
    }

    if (numPendingTests > 0 || numTodoTests > 0) {
      console.error(`${path}: ${numPendingTests} skipped, ${numTodoTests} todo`);
      process.exitCode = 1;
    }
  } catch {
    console.error(`Could not read a valid Vitest report at ${path}`);
    process.exitCode = 1;
  }
}
