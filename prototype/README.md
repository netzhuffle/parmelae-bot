# Disposable isolation comparison for #201

Run `bash prototype/linux.sh` on Ubuntu or `bun prototype/probe.ts macos` on a Mac outside another sandbox. The control uses only JavaScript guards. The other workers add seccomp or Seatbelt. The probe uses local sentinels and a harmless printf child.

With guards alone, saved references reached both local listeners and ran the marker. With the OS policy, the listeners and marker received nothing, and guarded requests failed the run even after being caught. The OS denies operations independently. It does not report every caught syscall denial to JavaScript.

The optional Apple container comparison uses `bun prototype/container-boundary.ts` with a local Bun image. It isolated host loopback but still ran a guest child. Prefer OS restrictions plus request diagnostics in separate Bun processes. The Ubuntu run for the original probe is 51591914270.
