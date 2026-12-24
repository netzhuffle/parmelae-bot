import { dlopen, FFIType } from "bun:ffi";

export function lockLinux() {
  const { symbols: seccomp } = dlopen("libseccomp.so.2", {
    seccomp_init: { args: [FFIType.u32], returns: FFIType.ptr },
    seccomp_attr_set: { args: [FFIType.ptr, FFIType.u32, FFIType.u32], returns: FFIType.i32 },
    seccomp_syscall_resolve_name: { args: [FFIType.ptr], returns: FFIType.i32 },
    seccomp_rule_add: { args: [FFIType.ptr, FFIType.u32, FFIType.i32, FFIType.u32], returns: FFIType.i32 },
    seccomp_load: { args: [FFIType.ptr], returns: FFIType.i32 },
    seccomp_release: { args: [FFIType.ptr] },
  });

  const allow = 0x7fff0000;
  const eperm = 0x00050001;
  const ctx = seccomp.seccomp_init(allow);
  if (!ctx) throw new Error("seccomp_init failed");

  const check = (operation: string, status: number) => {
    if (status !== 0) throw new Error(`${operation} returned ${status}`);
  };

  try {
    // SCMP_FLTATR_CTL_TSYNC applies the filter to Bun's existing threads too.
    check("seccomp TSYNC", seccomp.seccomp_attr_set(ctx, 4, 1));
    const calls = ["socket", "socketpair", "execve", "execveat"];
    for (const name of calls) {
      const nr = seccomp.seccomp_syscall_resolve_name(Buffer.from(name + "\0"));
      if (nr < 0) throw new Error(`Could not resolve ${name}`);
      check(name, seccomp.seccomp_rule_add(ctx, eperm, nr, 0));
    }
    check("seccomp_load", seccomp.seccomp_load(ctx));
  } finally {
    seccomp.seccomp_release(ctx);
  }
}
