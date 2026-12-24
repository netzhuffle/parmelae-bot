import { dlopen } from 'bun:ffi';
import { realpathSync } from 'node:fs';

const profile = `(version 1)
(allow default)
(deny network* (with send-signal SIGKILL))
(deny process-fork (with send-signal SIGKILL))
(deny process-exec (require-not (literal (param "BUN"))) (with send-signal SIGKILL))`;

export function workerCommand(entry: string): string[] {
  const bun = realpathSync(process.execPath);
  const argv = [bun, '--no-env-file', entry];
  if (process.platform === 'linux') return argv;
  if (process.platform !== 'darwin') throw new Error('Verification requires Linux or macOS');
  return ['/usr/bin/sandbox-exec', '-p', profile, '-D', `BUN=${bun}`, ...argv];
}

function checkSeatbelt() {
  const { symbols } = dlopen('/usr/lib/libSystem.B.dylib', {
    sandbox_check: { args: ['i32', 'ptr', 'i32'], returns: 'i32' },
  });
  for (const operation of ['process-fork', 'network-outbound']) {
    if (symbols.sandbox_check(process.pid, Buffer.from(operation + '\0'), 0) !== 1) {
      throw new Error(`Missing sandbox restriction for ${operation}`);
    }
  }
}

function installSeccomp() {
  // SIGSYS from a blocked syscall must not start a host crash reporter.
  const { symbols: libc } = dlopen('libc.so.6', {
    prctl: { args: ['i32', 'u64', 'u64', 'u64', 'u64'], returns: 'i32' },
  });
  const PR_SET_DUMPABLE = 4;
  if (libc.prctl(PR_SET_DUMPABLE, 0, 0, 0, 0) !== 0) throw new Error('Cannot disable core dumps');

  const { symbols: seccomp } = dlopen('libseccomp.so.2', {
    seccomp_init: { args: ['u32'], returns: 'ptr' },
    seccomp_attr_set: { args: ['ptr', 'u32', 'u32'], returns: 'i32' },
    seccomp_syscall_resolve_name: { args: ['ptr'], returns: 'i32' },
    seccomp_rule_add_array: { args: ['ptr', 'u32', 'i32', 'u32', 'ptr'], returns: 'i32' },
    seccomp_load: { args: ['ptr'], returns: 'i32' },
    seccomp_release: { args: ['ptr'] },
  });
  const allow = 0x7fff0000;
  const killProcess = 0x80000000;
  const errnoENOSYS = 0x00050026;
  const ctx = seccomp.seccomp_init(allow);
  if (!ctx) throw new Error('seccomp_init failed');

  function check(operation: string, status: number) {
    if (status !== 0) throw new Error(`seccomp ${operation} failed with status ${status}`);
  }

  try {
    // SCMP_FLTATR_CTL_TSYNC also restricts Bun's existing threads.
    check('TSYNC', seccomp.seccomp_attr_set(ctx, 4, 1));
    const restrict = (name: string, action = killProcess, filter: Uint32Array | null = null) => {
      const nr = seccomp.seccomp_syscall_resolve_name(Buffer.from(name + '\0'));
      if (nr === -1) throw new Error(`Unknown syscall ${name}`);
      check(name, seccomp.seccomp_rule_add_array(ctx, action, nr, filter ? 1 : 0, filter));
    };
    for (const name of [
      'socket',
      'socketpair',
      'connect',
      'io_uring_setup',
      'execve',
      'execveat',
    ]) {
      restrict(name);
    }
    if (process.arch === 'x64') {
      restrict('fork');
      restrict('vfork');
    }
    // clone3 hides the flags behind a pointer. Make libc fall back to clone,
    // where scmp_arg_cmp can match (argument 0 & CLONE_THREAD) == 0.
    restrict('clone3', errnoENOSYS);
    restrict('clone', killProcess, new Uint32Array([0, 7, 0x10000, 0, 0, 0]));
    check('load', seccomp.seccomp_load(ctx));
  } finally {
    seccomp.seccomp_release(ctx);
  }
}

export function installIsolation(onViolation: (detail: string) => void): void {
  if (process.platform === 'linux') installSeccomp();
  else if (process.platform === 'darwin') checkSeatbelt();
  else throw new Error('Verification requires Linux or macOS');

  const block = (operation: string) => () => {
    const detail = `Blocked ${operation}`;
    onViolation(detail);
    throw new Error(detail);
  };
  globalThis.fetch = Object.assign(block('fetch'), { preconnect: block('fetch.preconnect') });
  Bun.spawn = block('Bun.spawn');
  Bun.spawnSync = block('Bun.spawnSync');
  Bun.connect = block('Bun.connect');
  Object.assign(Bun, { $: block('Bun.$') });
}
