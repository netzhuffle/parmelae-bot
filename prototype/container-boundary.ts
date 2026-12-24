if (process.argv[2] === "child") {
  const hostPort = Number(process.argv[3]);
  const listener = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("guest fixture") });
  if (listener.port === hostPort) throw new Error("the guest fixture and host sentinel used the same port");
  const local = await fetch(listener.url).then((response) => response.text());
  let hostResult;
  try {
    hostResult = await fetch(`http://127.0.0.1:${hostPort}`, {
      signal: AbortSignal.timeout(1500),
    }).then((response) => response.text());
  } catch (cause) {
    hostResult = (cause as Error & { code?: string }).code;
  }
  const markerProcess = Bun.spawnSync(["/usr/bin/printf", "fixture-child"]);
  await listener.stop(true);
  console.log(JSON.stringify({ local, hostResult, marker: markerProcess.stdout.toString() }));
} else {
  const outcomes = [];
  for (const width of [1, 4]) {
    for (let repeat = 0; repeat < 5; repeat++) {
      const modes = repeat % 2 === 0 ? ["native", "container"] : ["container", "native"];
      for (const mode of modes) {
        const launch = async () => {
          let hits = 0;
          const listener = Bun.serve({
            hostname: "127.0.0.1", port: 0,
            fetch: () => {
              ++hits;
              return new Response("host fixture");
            },
          });
          try {
            const args = [process.execPath, "--no-env-file", import.meta.path];
            if (mode === "container") {
              args.splice(0, args.length, "/opt/homebrew/bin/container", "run", "--rm", "--arch", "arm64",
                "--network", "none", "--no-dns", "--cap-drop", "ALL", "--user", "1000:1000", "--workdir", "/",
                "--cpus", "1", "--memory", "256MiB", "--read-only",
                "--mount", `type=bind,source=${import.meta.dir},target=/probe,readonly`,
                "--entrypoint", "/usr/local/bin/bun", "oven/bun:1.5.0",
                "--no-env-file", "/probe/container-boundary.ts");
            }
            const start = performance.now();
            const child = Bun.spawn([...args, "child", String(listener.port)], {
              stdio: ["ignore", "pipe", "pipe"],
              env: mode === "native" ? { PATH: "/usr/bin:/bin", NO_PROXY: "*" } : process.env,
            });
            const timeout = setTimeout(() => child.kill("SIGTERM"), 10000);
            const [stdout, stderr, exit] = await Promise.all([
              new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
            ]);
            clearTimeout(timeout);
            const settledMs = performance.now() - start;
            if (exit !== 0) throw new Error(`${mode} exit ${exit}: ${stderr}`);
            const data = JSON.parse(stdout);
            const expected = mode === "container" ? "ECONNREFUSED" : "host fixture";
            if (data.hostResult !== expected || data.local !== "guest fixture" || data.marker !== "fixture-child"
              || hits !== Number(mode === "native")) {
              throw new Error(`unexpected ${mode} result: ${stdout}; host listener hits ${hits}`);
            }
            return { settledMs, hits, ...data };
          } finally {
            await listener.stop(true);
          }
        };
        const start = performance.now();
        const runs = await Promise.all(Array.from({ length: width }, launch));
        outcomes.push({ width, repeat, mode, batchMs: performance.now() - start, runs });
      }
    }
  }
  console.log(JSON.stringify(outcomes, null, 2));
}
