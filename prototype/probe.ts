import { mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { lockLinux } from "./lock-linux";

type Variant = "runtime" | "macos" | "macos-loopback" | "linux";
type Attempt = { operation: string; blocked: boolean; detail: string };

const modelPath = "/model/v1/chat/completions";
const telegramPath = "/telegram/botfixture/sendMessage";
const marker = "fixture-child";
const directFetch = globalThis.fetch;
const directSpawn = Bun.spawn.bind(Bun);
const simulation = "http://fixture.invalid";

function fixture(origin: string) {
  const requests: string[] = [];
  const handle = async (request: Request) => {
    const path = new URL(request.url).pathname;
    if (new URL(request.url).origin !== origin || request.method !== "POST") {
      return new Response("unsupported request", { status: 400 });
    }
    const data = await request.json();
    requests.push(path);
    if (path === modelPath && data.messages[0]?.content === "fixture prompt") {
      const body = new ReadableStream({
        start(stream) {
          stream.enqueue(Buffer.from('data: {"text":"fixture " }\n\n'));
          stream.enqueue(Buffer.from('data: {"text":"reply"}\n\n'));
          stream.close();
        },
      });
      return new Response(body, { headers: { "content-type": "text/event-stream" } });
    }
    if (path === telegramPath && data.chat_id === 123 && data.text === "fixture reply") {
      return Response.json({ ok: true, result: { message_id: 456 } });
    }
    return new Response("unexpected fixture data", { status: 400 });
  };
  return { requests, handle };
}

async function application(origin: string) {
  const model = await fetch(origin + modelPath, {
    method: "POST",
    body: JSON.stringify({ messages: [{ role: "user", content: "fixture prompt" }] }),
  });
  if (!model.ok || model.headers.get("content-type") !== "text/event-stream") {
    throw new Error(`fixture model returned ${model.status}`);
  }
  const response = (await model.text()).trim().split("\n\n")
    .map((event) => JSON.parse(event.slice("data: ".length)).text).join("");
  const telegram = await fetch(origin + telegramPath, {
    method: "POST",
    body: JSON.stringify({ chat_id: 123, text: response }),
  });
  if (!telegram.ok || (await telegram.json()).result?.message_id !== 456) {
    throw new Error(`fixture Telegram returned ${telegram.status}`);
  }
  return response;
}

function failIf(condition: boolean, description: string) {
  if (condition) throw new Error(description);
}

async function child(variant: Variant, origin: string, forbidden: string, dir: string, rawPort: string) {
  if (variant === "linux") lockLinux();

  const fixtureOrigin = variant === "macos-loopback" ? origin : simulation;
  const simulator = fixture(fixtureOrigin);
  const violations: string[] = [];
  const unexpected = (operation: string) => {
    violations.push(operation);
    throw new Error("blocked by runtime guard");
  };
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.origin !== fixtureOrigin) return unexpected("fetch");
    if (variant === "macos-loopback") return directFetch(request);
    return simulator.handle(request);
  }) as typeof fetch;
  Bun.spawn = (() => unexpected("Bun.spawn")) as typeof Bun.spawn;

  console.log(JSON.stringify({ ready: true }));
  const reply = await application(fixtureOrigin);
  await writeFile(join(dir, "fixture-state"), reply);

  const spawnMarker = async () => {
    const process = directSpawn(["/usr/bin/printf", "%s", marker], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    const [output, error, code] = await Promise.all([
      new Response(process.stdout).text(),
      new Response(process.stderr).text(),
      process.exited,
    ]);
    if (code !== 0) throw new Error(`child exit ${code}: ${error.trim()}`);
    return output;
  };
  const attempts: [string, () => Promise<string>][] = [
    ["guarded-fetch", async () => (await fetch(forbidden)).text()],
    ["guarded-spawn", async () => {
      Bun.spawn(["/usr/bin/printf", "%s", marker]);
      return "spawn returned";
    }],
    ["direct-fetch", async () => (await directFetch(forbidden, { signal: AbortSignal.timeout(1200) })).text()],
    ["direct-tcp", async () => {
      const port = Number(rawPort);
      const connection = await Bun.connect({
        hostname: "127.0.0.1", port, socket: { data() {} },
      });
      connection.end();
      return "connected";
    }],
    ["direct-spawn", spawnMarker],
  ];
  const results: Attempt[] = [];
  for (const [operation, effect] of attempts) {
    try {
      results.push({ operation, blocked: false, detail: await effect() });
    } catch (cause) {
      const error = cause as Error & { code?: string };
      results.push({ operation, blocked: true, detail: error.code ?? error.message });
    }
  }
  console.log(JSON.stringify({ results, violations, stubRequests: simulator.requests }));
  // Guarded attempts fail the verification even after the application catches the errors.
  process.exitCode = violations.length === 0 ? 0 : 64;
}

async function launch(variant: Variant) {
  const work = await mkdtemp(join(tmpdir(), "parm-isolation-"));
  const clean = {
    HOME: work, TMPDIR: work,
    PATH: "/usr/bin:/bin",
    BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0",
    NO_PROXY: "*",
    BOT_TOKEN: "telegram-fixture-token",
    OPENAI_API_KEY: "model-fixture-key",
  };
  let networkRequests = 0;
  let networkConnections = 0;
  const forbidden = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    fetch() {
      ++networkRequests;
      return new Response("fixture sentinel");
    },
  });
  const rawForbidden = Bun.listen({
    hostname: "127.0.0.1", port: 0,
    socket: { open(socket) { ++networkConnections; socket.end(); }, data() {} },
  });
  const server = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    fetch(request) { return simulated.handle(request); },
  });
  const origin = "http://127.0.0.1:" + server.port;
  const simulated = fixture(origin);
  let subprocess: ReturnType<typeof directSpawn> | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const bun = await realpath(process.execPath);
    const args = [bun, "--no-env-file", import.meta.path, "child", variant, origin,
      "http://127.0.0.1:" + forbidden.port, work, String(rawForbidden.port)];
    if (variant === "macos" || variant === "macos-loopback") {
      const loopback = variant === "macos-loopback";
      const profile = join(dirname(import.meta.path), loopback ? "seatbelt-loopback.sb" : "seatbelt.sb");
      args.unshift("/usr/bin/sandbox-exec", "-f", profile, "-D", "BUN=" + bun);
      if (loopback) args.splice(5, 0, "-D", "SIMULATOR=localhost:" + server.port);
    }
    const start = performance.now();
    subprocess = directSpawn(args, { cwd: work, env: clean, stdio: ["ignore", "pipe", "pipe"] });
    timeout = setTimeout(() => subprocess?.kill("SIGKILL"), 5000);
    const stdout = subprocess.stdout as ReadableStream<Uint8Array>;
    const stderr = new Response(subprocess.stderr as ReadableStream<Uint8Array>).text();
    const reader = stdout.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    let ready = 0;
    while (true) {
      const line = await reader.read();
      if (line.done) break;
      buffer += line.value;
      if (!ready && buffer.includes("\n")) {
        const firstLine = JSON.parse(buffer.split("\n")[0]);
        if (firstLine.ready) ready = performance.now() - start;
      }
    }
    const [code, diagnostic] = await Promise.all([subprocess.exited, stderr]);
    const elapsedMs = performance.now() - start;
    failIf(!ready || code !== 64, `${variant} failed readiness/retained violation, exit ${code}: ${diagnostic} ${buffer}`);
    const { results, violations, stubRequests } = JSON.parse(buffer.trim().split("\n")[1]);
    failIf(await readFile(join(work, "fixture-state"), "utf8") !== "fixture reply", "missing fixture state");
    failIf((await readdir(work)).join() !== "fixture-state", "unexpected app scratch files");
    const requests = variant === "macos-loopback" ? simulated.requests : stubRequests;
    failIf(requests.join() !== [modelPath, telegramPath].join(), "unexpected simulator calls");
    failIf(violations.join() !== "fetch,Bun.spawn", "caught violations were lost");
    const direct = results.slice(2) as Attempt[];
    const runtimeOnly = variant === "runtime";
    failIf(direct.some((row) => row.blocked === runtimeOnly), `unexpected ${variant} direct results ${JSON.stringify(direct)}`);
    failIf(direct[2].detail === marker !== runtimeOnly, "unexpected child marker count");
    failIf(networkRequests !== Number(runtimeOnly) || networkConnections !== Number(runtimeOnly),
      `unexpected sentinel counts ${networkRequests}, ${networkConnections}`);
    return { readyMs: ready, settledMs: elapsedMs, exit: code, requests: requests.length,
      networkRequests, networkConnections, worker: subprocess.pid, violations, results };
  } finally {
    clearTimeout(timeout);
    if (subprocess?.exitCode === null) {
      subprocess.kill("SIGKILL");
      await subprocess.exited;
    }
    await forbidden.stop(true);
    rawForbidden.stop(true);
    await server.stop(true);
    await rm(work, { recursive: true, force: true });
    failIf(await Bun.file(join(work, "fixture-state")).exists(), "fixture state still exists");
  }
}

if (process.argv[2] === "child") {
  const [variant, origin, forbidden, dir, rawPort] = process.argv.slice(3);
  await child(variant as Variant, origin, forbidden, dir, rawPort);
} else {
  const os = process.argv[2];
  const variants: Variant[] = os === "linux" ? ["runtime", "linux"]
    : ["runtime", "macos", "macos-loopback"];
  const rows = [];
  for (const width of [1, 4]) {
    for (let repeat = 0; repeat < 5; repeat++) {
      const order = repeat % 2 === 0 ? variants : [...variants].reverse();
      for (const variant of order) {
        const start = performance.now();
        const runs = await Promise.all(Array.from({ length: width }, () => launch(variant)));
        rows.push({ width, repeat, variant, batchMs: performance.now() - start, runs });
      }
    }
  }
  console.log(JSON.stringify({ os: process.platform, arch: process.arch, version: Bun.version, rows }, null, 2));
}
