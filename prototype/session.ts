import { appendFileSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";

export const read = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const save = (path: string, data: unknown) => {
  writeFileSync(path + ".tmp", JSON.stringify(data));
  renameSync(path + ".tmp", path);
};

type Message = { actor: string; id: string; text: string };
type Action =
  | { kind: "send"; message: Message }
  | { kind: "reply"; request: string; text: string };
type Pending = { id: string; model: string; messages: Message[] };
type Output = { replyTo: string; text: string };
type State =
  | { phase: "ready" }
  | { phase: "waiting"; pending: Pending }
  | { phase: "settled"; output: Output };
type Identity = { id: string; pid: number };
type Command = { session: string; action: Action | { kind: "stop" } };

export class Session {
  readonly identity: Identity = { id: crypto.randomUUID(), pid: process.pid };
  readonly messages: Message[] = [];
  state: State = { phase: "ready" };

  constructor(readonly evidence: string) {
    mkdirSync(evidence, { recursive: true });
    this.event("ready", this.identity);
  }

  event(kind: string, payload: unknown) {
    appendFileSync(this.evidence + "/events.jsonl", JSON.stringify({ kind, payload }) + "\n");
  }

  step(action: Action): State {
    if (action.kind === "send") {
      if (this.state.phase === "waiting") throw Error("reply required before sending a new message");
      this.messages.push(action.message);
      if (/^@Parmelae\b/.test(action.message.text)) {
        const pending = { id: "model-1", model: "synthetic", messages: [...this.messages] };
        this.state = { phase: "waiting", pending };
        this.event("model.request", pending);
      }
    } else {
      if (this.state.phase !== "waiting" || this.state.pending.id !== action.request) {
        throw Error("no matching pending model request: " + action.request);
      }
      const output = { replyTo: this.messages.at(-1)!.id, text: action.text };
      this.state = { phase: "settled", output };
      this.event("telegram.delivery", output);
    }
    appendFileSync(this.evidence + "/inputs.jsonl", JSON.stringify(action) + "\n");
    return this.state;
  }

  stop() {
    this.event("stopped", this.identity);
  }
}

export async function worker(control: string, evidence: string) {
  const session = new Session(evidence);
  mkdirSync(control, { mode: 0o700 });
  const snapshot = () => save(control + "/state.json", { ...session.identity, ...session.state });
  snapshot();
  try {
    for (;;) {
      for (const name of readdirSync(control).filter((name) => name.startsWith("cmd-") && name.endsWith(".json")).sort()) {
        const path = control + "/" + name;
        const command = read(path) as Command;
        rmSync(path);
        const resultPath = control + "/ack-" + name;
        if (command.session !== session.identity.id) {
          save(resultPath, { error: "session identity mismatch" });
        } else if (command.action.kind === "stop") {
          return;
        } else {
          try {
            session.step(command.action);
            snapshot();
            save(resultPath, { ok: true });
          } catch (error) {
            save(resultPath, { error: (error as Error).message });
          }
        }
      }
      await Bun.sleep(10);
    }
  } finally {
    session.stop();
    rmSync(control, { recursive: true });
  }
}

export function status(control: string) {
  const snapshot = read(control + "/state.json") as Identity & State;
  process.kill(snapshot.pid, 0);
  return snapshot;
}

export async function dispatch(control: string, command: Command) {
  const name = "cmd-" + crypto.randomUUID() + ".json";
  save(control + "/" + name, command);
  const ackPath = control + "/ack-" + name;
  for (let i = 0; i < 200; i++) {
    if (command.action.kind === "stop" && !(await Bun.file(control + "/state.json").exists())) return;
    if (await Bun.file(ackPath).exists()) {
      const { error } = read(ackPath) as { error?: string };
      rmSync(ackPath);
      if (error) throw Error(error);
      return;
    }
    await Bun.sleep(10);
  }
  throw Error("session did not acknowledge " + command.action.kind);
}
