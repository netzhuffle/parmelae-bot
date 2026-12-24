import { test, jest } from 'bun:test';
test('measure without fake clock', () => {
  const nano = Bun.nanoseconds.bind(Bun);
  const perf = performance.now.bind(performance);
  const hr = process.hrtime.bigint.bind(process.hrtime);
  const date = Date.now.bind(Date);
  const begin = [nano(), perf(), hr(), date()];
  const timer = Bun.sleep.bind(Bun);
  jest.useFakeTimers();
  jest.setSystemTime(new Date(1800000000000));
  const end = [nano(), perf(), hr(), date()];
  console.log({begin, end});
  jest.useRealTimers();
});
