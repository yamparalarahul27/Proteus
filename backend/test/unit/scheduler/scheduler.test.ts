import { afterEach, describe, expect, it, vi } from "vitest";
import { registerJobs } from "../../../src/scheduler/jobs.js";
import { createScheduler } from "../../../src/scheduler/scheduler.js";
import { FakeClock } from "../../fakes/fake-clock.js";

const start = new Date("2026-12-10T04:05:00.000Z");

function harness() {
  return {
    clock: new FakeClock(start),
    journal: vi.fn(),
    log: { debug: vi.fn(), error: vi.fn() },
  };
}

function registrations() {
  return {
    settings: {
      discovery_interval_sec: 30,
      regime_interval_sec: 60,
      book_interval_hours: 2,
      book_slot_offset_min: 5,
      positions_interval_sec: 10,
      signal_expiry_interval_sec: 20,
      proof_time_utc: "00:05",
    },
    discovery: vi.fn(),
    screen: vi.fn(),
    regime: vi.fn(),
    books: vi.fn(),
    positions: vi.fn(),
    expireSignals: vi.fn(),
    reconcile: vi.fn(),
    proof: vi.fn(),
    retryProof: vi.fn(),
    hasScreenRun: vi.fn(() => true),
    hasRegimeSnapshot: vi.fn(() => true),
    hasSubmittedSignals: vi.fn(() => false),
  };
}

afterEach(() => vi.useRealTimers());

describe("scheduler", () => {
  it("SCHED-001 registers job cadences and runs screen after discovery", async () => {
    const services = registrations();
    const jobs = registerJobs(services);
    expect(jobs.map(({ name }) => name)).toEqual([
      "discovery", "regime", "books", "positions", "signal-expiry", "reconcile", "proof", "proof-retry",
    ]);
    const dependencies = harness();
    const { runDue } = createScheduler({ ...dependencies, jobs });

    await runDue(dependencies.clock.now());
    expect(services.discovery).toHaveBeenCalledTimes(1);
    expect(services.screen).toHaveBeenCalledTimes(1);
    expect(services.screen.mock.invocationCallOrder[0]).toBeGreaterThan(
      services.discovery.mock.invocationCallOrder[0]!,
    );
    expect(services.regime).toHaveBeenCalledTimes(1);
    expect(services.positions).toHaveBeenCalledTimes(1);

    await runDue(new Date(start.getTime() + 9_999));
    expect(services.positions).toHaveBeenCalledTimes(1);
    await runDue(new Date(start.getTime() + 10_000));
    expect(services.positions).toHaveBeenCalledTimes(2);
    await runDue(new Date(start.getTime() + 30_000));
    expect(services.discovery).toHaveBeenCalledTimes(2);
    expect(services.regime).toHaveBeenCalledTimes(1);
    await runDue(new Date(start.getTime() + 60_000));
    expect(services.discovery).toHaveBeenCalledTimes(3);
    expect(services.regime).toHaveBeenCalledTimes(2);
    expect(services.hasSubmittedSignals).toHaveBeenCalled();
  });

  it("SCHED-001 runs the daily proof at the configured UTC time and retries hourly", async () => {
    const services = registrations();
    const { runDue } = createScheduler({ ...harness(), jobs: registerJobs(services) });
    await runDue(new Date("2026-12-10T00:04:59Z"));
    expect(services.proof).not.toHaveBeenCalled();
    expect(services.retryProof).toHaveBeenCalledTimes(1);

    await runDue(new Date("2026-12-10T00:05:00Z"));
    expect(services.proof).toHaveBeenCalledTimes(1);
    expect(services.retryProof).toHaveBeenCalledTimes(1);
    await runDue(new Date("2026-12-10T01:04:59Z"));
    expect(services.retryProof).toHaveBeenCalledTimes(2);
    expect(services.proof).toHaveBeenCalledTimes(1);
    await runDue(new Date("2026-12-11T00:05:00Z"));
    expect(services.proof).toHaveBeenCalledTimes(2);
  });

  it("SCHED-001 starts a timer that dispatches jobs at the next due time", async () => {
    vi.useFakeTimers();
    const dependencies = harness();
    const run = vi.fn();
    const scheduler = createScheduler({
      ...dependencies,
      jobs: [{ name: "positions", intervalMs: 1_000, run }],
    });

    scheduler.start();
    await vi.advanceTimersByTimeAsync(999);
    expect(run).toHaveBeenCalledExactlyOnceWith(start);
    dependencies.clock.advance(1_000);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);
    expect(run).toHaveBeenLastCalledWith(dependencies.clock.now());
    await scheduler.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("SCHED-002 skips a due occurrence while the same job is active", async () => {
    vi.useFakeTimers();
    const dependencies = harness();
    let finish = () => {};
    const slow = vi.fn().mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    const independent = vi.fn();
    const { runDue } = createScheduler({
      ...dependencies,
      jobs: [
        { name: "slow", intervalMs: 1_000, run: slow },
        { name: "independent", intervalMs: 1_000, run: independent },
      ],
    });

    const firstTick = runDue(dependencies.clock.now());
    await vi.advanceTimersByTimeAsync(0);
    dependencies.clock.advance(1_000);
    await runDue(dependencies.clock.now());
    expect(slow).toHaveBeenCalledTimes(1);
    expect(independent).toHaveBeenCalledTimes(2);
    expect(dependencies.log.debug).toHaveBeenCalledWith({ job: "slow" }, expect.any(String));
    finish();
    await firstTick;
    await runDue(dependencies.clock.now());
    expect(slow).toHaveBeenCalledTimes(1);
    dependencies.clock.advance(1_000);
    await runDue(dependencies.clock.now());
    expect(slow).toHaveBeenCalledTimes(2);
  });

  it("SCHED-002 stops dispatching and drains for at most 20 seconds", async () => {
    vi.useFakeTimers();
    const dependencies = harness();
    let finish = () => {};
    const run = vi.fn().mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    const scheduler = createScheduler({
      ...dependencies,
      jobs: [{ name: "slow", intervalMs: 1_000, run }],
    });
    scheduler.start();
    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    const drained = vi.fn();
    const stopping = scheduler.stop().then(drained);
    await vi.advanceTimersByTimeAsync(19_999);
    expect(drained).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await stopping;
    expect(drained).toHaveBeenCalledTimes(1);
    await scheduler.runDue(new Date(start.getTime() + 20_000));
    expect(run).toHaveBeenCalledTimes(1);
    finish();
    await scheduler.stop();
  });

  it("SCHED-003 journals discovery failures, skips screen, and keeps scheduling", async () => {
    const dependencies = harness();
    const services = registrations();
    services.discovery.mockImplementationOnce(() => { throw new Error("source unavailable"); });
    services.discovery.mockRejectedValueOnce(Object.assign(new Error("already recorded"), { journaled: true }));
    dependencies.journal.mockRejectedValueOnce(new Error("database unavailable"));
    const { runDue } = createScheduler({ ...dependencies, jobs: registerJobs(services) });

    await runDue(dependencies.clock.now());
    expect(dependencies.journal).toHaveBeenCalledWith("JOB_FAILED", {
      job: "discovery",
      error: "source unavailable",
    });
    expect(dependencies.log.error).toHaveBeenCalledTimes(1);
    expect(services.screen).not.toHaveBeenCalled();
    expect(services.positions).toHaveBeenCalledTimes(1);
    await runDue(new Date(start.getTime() + 30_000));
    expect(dependencies.journal).toHaveBeenCalledTimes(1);
    expect(services.screen).not.toHaveBeenCalled();
    await runDue(new Date(start.getTime() + 60_000));
    expect(services.screen).toHaveBeenCalledTimes(1);
  });

  it("SCHED-004 retries a recent startup slot when both book prerequisites exist", async () => {
    const services = registrations();
    services.hasScreenRun.mockReturnValueOnce(false);
    services.hasRegimeSnapshot.mockReturnValueOnce(true).mockReturnValueOnce(false);
    const dependencies = harness();
    const { runDue } = createScheduler({ ...dependencies, jobs: registerJobs(services) });

    await runDue(new Date("2026-12-10T04:34:57.000Z"));
    expect(services.books).not.toHaveBeenCalled();
    await runDue(new Date("2026-12-10T04:34:58.000Z"));
    expect(services.books).not.toHaveBeenCalled();
    await runDue(new Date("2026-12-10T04:34:59.000Z"));
    expect(services.books).toHaveBeenCalledExactlyOnceWith(start);
    await runDue(new Date("2026-12-10T04:34:59.999Z"));
    expect(services.books).toHaveBeenCalledTimes(1);
    await runDue(new Date("2026-12-10T06:05:00.000Z"));
    expect(services.books).toHaveBeenLastCalledWith(new Date("2026-12-10T06:05:00.000Z"));
  });

  it("SCHED-004 skips startup slots aged 30 minutes and lets the book runner deduplicate across restarts", async () => {
    const services = registrations();
    const completed = new Set<number>([start.getTime()]);
    const bookWork = vi.fn();
    services.books.mockImplementation((slot: Date) => {
      if (!completed.has(slot.getTime())) {
        completed.add(slot.getTime());
        bookWork(slot);
      }
    });
    const makeScheduler = () => createScheduler({ ...harness(), jobs: registerJobs(services) });

    await makeScheduler().runDue(new Date("2026-12-10T04:35:00.000Z"));
    expect(services.books).not.toHaveBeenCalled();
    await makeScheduler().runDue(new Date("2026-12-10T04:34:59.999Z"));
    expect(bookWork).not.toHaveBeenCalled();
    await makeScheduler().runDue(new Date("2026-12-10T06:05:00.000Z"));
    await makeScheduler().runDue(new Date("2026-12-10T06:05:00.001Z"));
    expect(bookWork).toHaveBeenCalledExactlyOnceWith(new Date("2026-12-10T06:05:00.000Z"));
  });
});
