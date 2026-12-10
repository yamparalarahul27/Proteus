import { EventEmitter } from 'node:events';
import { expect, it, vi } from 'vitest';
import { runMain } from '../../../src/main.js';

function fixture() {
  const order: string[] = [];
  const signals = new EventEmitter();
  const exit = vi.fn((code: number) => { order.push(`exit ${code}`); });
  const failure = vi.fn();
  const lifecycle = {
    configure: () => { order.push('env'); return { port: 8090 }; },
    connect: () => { order.push('pool'); return { end: async () => { order.push('db close'); } }; },
    migrate: async () => { order.push('migrate'); },
    seed: async () => { order.push('seed'); },
    assemble: () => {
      order.push('assemble');
      return {
        listen: async () => { order.push('listen'); },
        startScheduler: () => { order.push('scheduler start'); },
        stopScheduler: async () => { order.push('scheduler drain'); },
        closeSockets: (code: number) => { order.push(`ws ${code}`); },
        closeHttp: async () => { order.push('http close'); },
      };
    },
    ready: () => { order.push('ready'); },
    failure,
  };
  return { order, lifecycle, control: { signals, exit }, failure, exit };
}

it('MAIN-001 migrates and seeds before listening, then drains and closes on either signal', async () => {
  for (const signal of ['SIGTERM', 'SIGINT']) {
    const { order, lifecycle, control, exit } = fixture();
    await runMain(lifecycle, control);
    expect(order).toEqual(['env', 'pool', 'migrate', 'seed', 'assemble', 'listen', 'scheduler start', 'ready']);

    control.signals.emit(signal);
    control.signals.emit('SIGTERM');
    await vi.waitFor(() => expect(exit).toHaveBeenCalledExactlyOnceWith(0));
    expect(order.slice(8)).toEqual(['scheduler drain', 'ws 1001', 'http close', 'db close', 'exit 0']);
    expect(control.signals.listenerCount('SIGTERM')).toBe(0);
    expect(control.signals.listenerCount('SIGINT')).toBe(0);
  }
});

it('MAIN-001 reports the invalid variable and exits 1 before opening a pool', async () => {
  const { order, lifecycle, control, failure, exit } = fixture();
  const error = new Error('Invalid PORT');
  lifecycle.configure = () => { throw error; };

  await runMain(lifecycle, control);

  expect(failure).toHaveBeenCalledExactlyOnceWith(error);
  expect(exit).toHaveBeenCalledExactlyOnceWith(1);
  expect(order).toEqual(['exit 1']);
});

it('MAIN-001 closes the pool if migration fails before assembling the app', async () => {
  const { order, lifecycle, control, failure, exit } = fixture();
  const error = new Error('migration failed');
  lifecycle.migrate = async () => { throw error; };

  await runMain(lifecycle, control);

  expect(failure).toHaveBeenCalledExactlyOnceWith(error);
  expect(exit).toHaveBeenCalledExactlyOnceWith(1);
  expect(order).toEqual(['env', 'pool', 'db close', 'exit 1']);
});

it('MAIN-001 stops startup and closes the pool on SIGTERM during migration', async () => {
  const { order, lifecycle, control, exit } = fixture();
  let finishMigration = () => {};
  lifecycle.migrate = () => new Promise<void>((resolve) => { finishMigration = resolve; });

  const starting = runMain(lifecycle, control);
  control.signals.emit('SIGTERM');
  expect(exit).not.toHaveBeenCalled();
  finishMigration();
  await starting;
  await vi.waitFor(() => expect(exit).toHaveBeenCalledExactlyOnceWith(0));

  expect(order).toEqual(['env', 'pool', 'db close', 'exit 0']);
});
