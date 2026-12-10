import { ulid } from 'ulid';

export function newId(prefix: string, at?: Date): string {
  return `${prefix}_${ulid(at?.getTime())}`;
}
