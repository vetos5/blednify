import { afterAll, expect, test } from "bun:test";
import { loadConfig } from "../src/config";
import { startPeriodicScan } from "../src/scan-schedule";
import { testServer, wav } from "./fixtures";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("SCAN_INTERVAL_MIN: default 10, 0 = off, junk is refused", () => {
  expect(loadConfig({}).scanIntervalMin).toBe(10);
  expect(loadConfig({ SCAN_INTERVAL_MIN: "" }).scanIntervalMin).toBe(10);
  expect(loadConfig({ SCAN_INTERVAL_MIN: "0" }).scanIntervalMin).toBe(0);
  expect(loadConfig({ SCAN_INTERVAL_MIN: "30" }).scanIntervalMin).toBe(30);
  expect(() => loadConfig({ SCAN_INTERVAL_MIN: "-1" })).toThrow(/SCAN_INTERVAL_MIN/);
  expect(() => loadConfig({ SCAN_INTERVAL_MIN: "soon" })).toThrow(/SCAN_INTERVAL_MIN/);
});

test("0 starts no timer", () => {
  let scans = 0;
  expect(startPeriodicScan({ scanning: false, scan: async () => void scans++ }, 0)).toBeNull();
  expect(scans).toBe(0);
});

test("a tick never starts a scan while one is running", async () => {
  let scans = 0;
  const scanner = { scanning: true, scan: async () => void scans++ };
  const timer = startPeriodicScan(scanner, 1, undefined, 5)!;
  await sleep(40);
  expect(scans).toBe(0);
  scanner.scanning = false;
  await sleep(40);
  clearInterval(timer);
  expect(scans).toBeGreaterThan(0);
});

test("a failing scan is reported and the schedule keeps going", async () => {
  const errors: unknown[] = [];
  let scans = 0;
  const timer = startPeriodicScan(
    { scanning: false, scan: async () => { scans++; throw new Error("drive unmounted"); } },
    1,
    (err) => errors.push(err),
    5,
  )!;
  await sleep(40);
  clearInterval(timer);
  expect(scans).toBeGreaterThan(1);
  expect(errors.length).toBe(scans);
});

const srv = testServer({ "a.wav": wav({ title: "A" }) });
afterAll(() => srv.close());

test("a file copied in after start is indexed by the next tick", async () => {
  await srv.ctx.scanner.scan();
  const count = async () => ((await (await srv.app.request("/api/health")).json()) as { trackCount: number }).trackCount;
  expect(await count()).toBe(1);
  const timer = startPeriodicScan(srv.ctx.scanner, 1, undefined, 20)!;
  srv.write("b.wav", wav({ title: "B" }));
  for (let i = 0; i < 100 && (await count()) < 2; i++) await sleep(20);
  clearInterval(timer);
  expect(await count()).toBe(2);
});
