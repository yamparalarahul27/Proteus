import type { ZodIssue } from 'zod';

export interface SchemaIssue {
  path: readonly PropertyKey[];
  value: unknown;
}

function issuePaths(issues: ZodIssue[], parent: readonly PropertyKey[]): PropertyKey[][] {
  return issues.flatMap((issue) => {
    const path = [...parent, ...issue.path];
    if (issue.code !== 'invalid_union') return [path];
    const children = issue.errors.flatMap((branch) => issuePaths(branch, path));
    return children.length ? children : [path];
  });
}

function valueAt(input: unknown, path: readonly PropertyKey[]): unknown {
  let value = input;
  for (const key of path) {
    if (value === null || typeof value !== 'object' || !Object.hasOwn(value, key)) return undefined;
    value = (value as Record<PropertyKey, unknown>)[key];
  }
  return value;
}

export function* schemaIssues(issues: ZodIssue[], input: unknown, prefix: readonly PropertyKey[] = []): Generator<SchemaIssue> {
  const seen = new Set<string>();
  for (const path of issuePaths(issues, [])) {
    const key = JSON.stringify(path.map(String));
    if (seen.has(key)) continue;
    seen.add(key);
    yield { path: [...prefix, ...path], value: valueAt(input, path) };
  }
}

const sensitiveField = /^(?:headers?|authorization|cookie|(?:x[-_][\w-]+[-_])?api[-_]?key|(?:access[-_])?token|password|secret|url)$/i;
const sensitiveValue = /(?:[a-z][a-z\d+.-]*:)?\/\/|%3a%2f%2f|^\/|\bBearer\s|(?:api[-_]?key|authorization|password|secret)\s*[:=]/i;

export function formatSchemaIssue(issue: SchemaIssue, apiKey: string): string {
  function safeValue(value: unknown): string | number | boolean | null {
    if (typeof value === 'string') {
      if (sensitiveField.test(value) || sensitiveValue.test(value) || (apiKey && value.includes(apiKey))) return '[redacted]';
      return value.slice(0, 120);
    }
    if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
    if (value === undefined) return '[missing]';
    return Array.isArray(value) ? '[array]' : '[object]';
  }

  const hiddenValue = issue.path.some((key) => typeof key === 'string' && sensitiveField.test(key));
  return JSON.stringify({ path: issue.path.map(safeValue), value: hiddenValue ? '[redacted]' : safeValue(issue.value) });
}
