import { createInterface } from "node:readline/promises";
import { isDeepStrictEqual } from "node:util";
import { readFileSync } from "node:fs";
import { dispatch, read, Session, status, worker } from "./session";
import { checks, type Check } from "./scenario";

function declarativeChecks(path: string): Check[] {
  const parsed = read(path);
  if (!Array.isArray(parsed)) throw Error("checks must be an array");
  return parsed.map((entry, i) => {
    switch (entry?.at) {
      case "model-actors":
        if (Array.isArray(entry.equals) && entry.equals.every((v: unknown) => typeof v === "string")) return entry;
        break;
      case "reply-target":
      case "reply-text":
        if (typeof entry.equals === "string") return entry;
    }
    throw Error(path + ": checks[" + i + "] has an invalid assertion: " + JSON.stringify(entry));
  });
}

function replay(mode: string, recording: string, evidence: string, declarative: string) {
  if (mode !== "typed" && mode !== "json") throw Error("choose typed or json");
  const expected = mode === "typed" ? checks : declarativeChecks(declarative);
  const session = new Session(evidence);
  const inputs: Parameters<Session["step"]>[0][] = readFileSync(recording, "utf8").trim().split("\n").map((line) => JSON.parse(line));
  const actual = new Map<Check["at"], unknown>();
  try {
    for (const action of inputs) {
      const observed = session.step(action);
      if (observed.phase === "waiting") {
        actual.set("model-actors", observed.pending.messages.map((message) => message.actor));
      }
      if (observed.phase === "settled") {
        actual.set("reply-target", observed.output.replyTo);
        actual.set("reply-text", observed.output.text);
      }
    }
    for (const assertion of expected) {
      const value = actual.get(assertion.at);
      const result = { assertion: assertion.at, expected: assertion.equals, actual: value, pass: isDeepStrictEqual(value, assertion.equals) };
      session.event("assertion", result);
      console.log(JSON.stringify(result));
      if (!result.pass) process.exitCode = 1;
    }
  } finally {
    session.stop();
  }
}

const [operation, path, arg, arg2, arg3, ...rest] = process.argv.slice(2);
try {
  switch (operation) {
    case "worker":
      await worker(path, arg);
      break;
    case "status":
      console.log(JSON.stringify(status(path)));
      break;
    case "send":
      await dispatch(path, { session: arg, action: { kind: "send", message: { actor: arg2, id: arg3, text: rest[0] } } });
      break;
    case "reply":
      await dispatch(path, { session: arg, action: { kind: "reply", request: arg2, text: arg3 } });
      break;
    case "stop":
      await dispatch(path, { session: arg, action: { kind: "stop" } });
      break;
    case "inline": {
      const session = new Session(path);
      const terminal = createInterface({ input: process.stdin, output: process.stdout });
      try {
        console.log(JSON.stringify({ ...session.identity, ...session.state }));
        session.step({ kind: "send", message: { actor: "Bob", id: "m1", text: "The blue folder is on the shelf." } });
        const waiting = session.step({ kind: "send", message: { actor: "Alice", id: "m2", text: "@Parmelae remind me about it." } });
        if (waiting.phase !== "waiting") throw Error("expected a held request");
        console.log(JSON.stringify({ ...session.identity, ...waiting }));
        const text = await terminal.question("Manual reply through this invocation: ");
        const settled = session.step({ kind: "reply", request: waiting.pending.id, text });
        console.log(JSON.stringify({ ...session.identity, ...settled }));
      } finally {
        terminal.close();
        session.stop();
      }
      break;
    }
    case "replay":
      replay(path, arg, arg2, arg3);
      break;
    default:
      throw Error("unknown operation " + operation);
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
