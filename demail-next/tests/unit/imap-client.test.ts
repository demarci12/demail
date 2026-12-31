import { EventEmitter } from "node:events";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ImapClient } from "@/lib/mail/imap/client";

const connect = vi.hoisted(() => ({ tls: vi.fn(), net: vi.fn() }));
vi.mock("node:net", () => ({ default: { connect: connect.net } }));
vi.mock("node:tls", () => ({ default: { connect: connect.tls } }));
const options = { host: "mail.example.org", ip: "192.0.2.1", port: 993, security: "ssl" } as const;
const start = { ...options, port: 143, security: "starttls" as const, timeoutMs: 100 };
class Wire extends EventEmitter {
  commands: string[] = [];
  destroy = vi.fn();
  replies: string[] = [];
  send(text: string) { this.emit("data", Buffer.from(text)); }
  write(line: string) {
    this.commands.push(line.trim());
    const tag = line.split(" ")[0];
    const reply = this.replies.shift() ?? "$ OK done\r\n";
    if (reply) this.send(reply.replace("$", tag));
  }
}
let wire: Wire;
function ready(s: Wire, tls = true, greeting = "* OK hello\r\n") {
  queueMicrotask(() => {
    s.emit(tls ? "secureConnect" : "connect");
    queueMicrotask(() => { if (greeting) s.send(greeting); });
  });
  return s;
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date","setTimeout","clearTimeout"] });
  wire = new Wire();
  wire.replies.push("* CAPABILITY IMAP4rev1 MOVE\r\n$ OK ready\r\n");
  connect.tls.mockImplementation(() => ready(wire));
});
afterEach(() => { vi.useRealTimers(); });

test("validates the named TLS host, handles fragmented responses and reads messages without setting Seen", async () => {
  const client = await ImapClient.connect(options);
  expect(connect.tls).toHaveBeenCalledWith({ host: options.ip, port: 993, servername: options.host, minVersion: "TLSv1.2", rejectUnauthorized: true });
  const headers = "Message-ID: <one>\r\nX-Demail-Ref: job\r\nReferences: <old>\r\n";
  wire.replies.push("* LIST () \"/\" Inbox\r\n$ OK\r\n", "* 3 EXISTS\r\n* OK [UIDNEXT 8] hi\r\n$ OK\r\n",
    "* OK [UIDVALIDITY 9] hi\r\n$ OK\r\n", "* SEARCH 5 7\r\n$ OK\r\n",
    "* 1 FETCH (UID 5 BODY[] {" + Buffer.byteLength(headers) + "}\r\n" + headers + ")\r\n$ OK\r\n",
    "* 1 FETCH (UID 5 BODY[] {4}\r\nte");
  const notify = vi.fn();
  client.onUntagged = notify;
  expect(await client.list()).toMatchObject([{ name: "Inbox" }]);
  expect(await client.select("Inbox")).toMatchObject({ uidNext: 8 });
  expect(await client.selectForChange("Archive")).toMatchObject({ uidValidity: 9 });
  expect(await client.searchUids("ALL")).toEqual([5,7]);
  expect(await client.fetchIds([])).toEqual([]);
  expect(await client.fetchMessages([])).toEqual([]);
  expect(await client.fetchIds([5])).toEqual([{ uid: 5, messageId: "<one>", ref: "job", references: "<old>" }]);
  const pending = client.fetchMessages([5]);
  wire.send("st)\r\na7 OK done\r\n");
  expect((await pending)[0].body?.toString()).toBe("test");
  expect(wire.commands.at(-1)).toContain("BODY.PEEK[]<0.262144>");
  expect(notify).toHaveBeenCalled();
  await client.logout();
  expect(wire.destroy).toHaveBeenCalledOnce();
});

test("supports MOVE and limits fallback expunges to the requested UID", async () => {
  const client = await ImapClient.connect(options);
  wire.replies.push("$ OK [COPYUID 9 2 44] moved\r\n");
  expect(await client.moveUid(2,"Archive")).toEqual({ uidValidity: 9, uid: 44 });
  client.caps = ["UIDPLUS"];
  await client.moveUid(3,"Archive");
  client.caps = [];
  await client.moveUid(4,"Archive");
  expect(wire.commands.slice(1)).toEqual([
    'a2 UID MOVE 2 "Archive"', 'a3 UID COPY 3 "Archive"', "a4 UID STORE 3 +FLAGS.SILENT (\\Deleted)",
    "a5 UID EXPUNGE 3", 'a6 UID COPY 4 "Archive"', "a7 UID STORE 4 +FLAGS.SILENT (\\Deleted)",
  ]);
});

test("rechecks capabilities after STARTTLS and separates auth failures from protocol errors", async () => {
  const plain = new Wire();
  plain.replies.push("* CAPABILITY STARTTLS\r\n$ OK\r\n");
  connect.net.mockImplementation(() => ready(plain, false, "* PREAUTH hello\r\n"));
  connect.tls.mockImplementation(() => ready(wire,true,""));
  const client = await ImapClient.connect(start);
  expect(plain.commands).toEqual(["a1 CAPABILITY","a2 STARTTLS"]);
  expect(wire.commands).toEqual(["a3 CAPABILITY"]);
  expect(client.caps).toContain("MOVE");
  await expect(client.login("bad\nuser","mock")).rejects.toMatchObject({ kind: "auth" });
  client.caps = ["LOGINDISABLED"];
  await expect(client.login("user","mock")).rejects.toMatchObject({ kind: "auth" });
  client.caps.push("AUTH=PLAIN");
  await client.login("user","mock");
  expect(wire.commands.at(-1)).toMatch(/AUTHENTICATE PLAIN /);
  client.caps = [];
  wire.replies.push("$ NO private response\r\n","$ BAD failed\r\n");
  await expect(client.login('a"b',"mock")).rejects.toMatchObject({ kind: "auth", message: "The IMAP server refused the sign-in" });
  expect(wire.commands.at(-1)).toContain('LOGIN "a\\"b"');
  await expect(client.list()).rejects.toMatchObject({ kind: "protocol" });
});

test("IDLE reports new mail, ignores other updates and exits on timeout or disconnect", async () => {
  const client = await ImapClient.connect(options);
  wire.replies.push("+ waiting\r\n* 4 EXISTS\r\n", "* 1 RECENT\r\na2 OK done\r\n", "+ waiting\r\n", "a3 OK done\r\n",
    "$ NO disabled\r\n", "+ waiting\r\n* BYE closed\r\n");
  const changed = vi.fn();
  await client.idle(changed, 1000, () => changed.mock.calls.length > 0);
  expect(changed).toHaveBeenCalledOnce();
  const idle = client.idle(changed, 6000);
  await vi.advanceTimersByTimeAsync(6000);
  await idle;
  expect(wire.commands.filter(c => c === "DONE")).toHaveLength(2);
  await expect(client.idle(changed,500)).rejects.toMatchObject({ kind: "protocol" });
  await expect(client.idle(changed,500)).rejects.toMatchObject({ kind: "network" });
  wire.emit("close");
  wire.replies.push("");
  await client.logout();
  expect(wire.destroy).toHaveBeenCalledOnce();
});

test.each(["timeout","ssl","starttls"])("initial connection failures are bounded (%s)", async mode => {
  const open = () => {
    if (mode !== "timeout") queueMicrotask(() => wire.emit("error", Error("private")));
    return wire;
  };
  connect.net.mockImplementation(open);
  connect.tls.mockImplementation(open);
  const check = expect(ImapClient.connect(mode === "ssl" ? options : start)).rejects.toMatchObject({ kind: "network" });
  await vi.advanceTimersByTimeAsync(100);
  await check;
});

test.each(["missing","refused","timeout","error"])("never continues an unsuccessful TLS upgrade (%s)", async mode => {
  const plain = new Wire();
  if (mode !== "missing") plain.replies.push("* CAPABILITY STARTTLS\r\n$ OK\r\n");
  connect.net.mockImplementation(() => ready(plain,false, mode === "refused" ? "* BYE refused\r\n" : "* OK hi\r\n"));
  connect.tls.mockImplementation(() => {
    if (mode === "error") queueMicrotask(() => wire.emit("error", Error("private")));
    return wire;
  });
  const check = expect(ImapClient.connect(start)).rejects.toMatchObject({ kind: ["missing","refused"].includes(mode) ? "protocol" : "network" });
  await vi.advanceTimersByTimeAsync(101);
  await check;
  expect(wire.commands).toEqual([]);
  expect(plain.destroy.mock.calls.length + wire.destroy.mock.calls.length).toBe(1);
});

test("a stale tagged response cannot complete a later command", async () => {
  const client = await ImapClient.connect(options);
  wire.replies.push("a1 OK stale\r\n$ BAD refused\r\n");
  await expect(client.run("NOOP")).rejects.toMatchObject({kind:"protocol"});
  await client.logout();
});
