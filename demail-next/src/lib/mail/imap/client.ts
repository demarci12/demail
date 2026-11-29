import net from "node:net";
import tls from "node:tls";
import { capabilities, parseFetch, parseList, parseResponse, parseSearch, parseSelect, splitResponses, type Fetched, type Folder, type Response, type Selected } from "./parse";

export class ImapError extends Error {
  constructor(
    message: string,
    readonly kind: "auth" | "network" | "protocol",
  ) {
    super(message);
  }
}

export type ConnectOptions = {
  // Address to connect to (already checked as public); host is used for TLS verification only.
  ip: string;
  host: string;
  port: number;
  security: "ssl" | "starttls";
  timeoutMs?: number;
};

const quote = (s: string) => `"${s.replace(/["\\]/g, "\\$&")}"`;

// A small IMAP client: one command at a time, bounded by a per-command timeout. Passwords are never logged.
export class ImapClient {
  private buf: Buffer = Buffer.alloc(0);
  private queue: Response[] = [];
  private waiter: (() => void) | null = null;
  private closed: Error | null = null;
  private n = 0;
  caps: string[] = [];
  onUntagged: ((r: Response) => void) | null = null;

  private constructor(
    private socket: net.Socket,
    private readonly timeoutMs: number,
  ) {
    this.attach();
  }

  private attach() {
    this.socket.on("data", (d: Buffer) => {
      this.buf = Buffer.concat([this.buf, d]);
      const { responses, rest } = splitResponses(this.buf);
      this.buf = rest;
      for (const raw of responses) {
        const r = parseResponse(raw);
        this.queue.push(r);
        if (r.kind === "untagged") this.onUntagged?.(r);
      }
      this.wake();
    });
    const fail = () => {
      this.closed ??= new ImapError("The IMAP connection was lost", "network");
      this.wake();
    };
    this.socket.on("error", fail);
    this.socket.on("close", fail);
  }

  private wake() {
    const w = this.waiter;
    this.waiter = null;
    w?.();
  }

  private next(timeoutMs: number): Promise<Response> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiter = null;
        reject(new ImapError("The IMAP server did not answer in time", "network"));
      }, timeoutMs);
      const check = () => {
        const r = this.queue.shift();
        if (r) {
          clearTimeout(timer);
          resolve(r);
        } else if (this.closed) {
          clearTimeout(timer);
          reject(this.closed);
        } else this.waiter = check;
      };
      check();
    });
  }

  static async connect(o: ConnectOptions): Promise<ImapClient> {
    const timeoutMs = o.timeoutMs ?? 15_000;
    const socket = await new Promise<net.Socket>((resolve, reject) => {
      const s =
        o.security === "ssl"
          ? tls.connect({ host: o.ip, port: o.port, servername: o.host, rejectUnauthorized: true, minVersion: "TLSv1.2" })
          : net.connect({ host: o.ip, port: o.port });
      const timer = setTimeout(() => {
        s.destroy();
        reject(new ImapError("Could not reach the IMAP server", "network"));
      }, timeoutMs);
      s.once(o.security === "ssl" ? "secureConnect" : "connect", () => {
        clearTimeout(timer);
        resolve(s);
      });
      s.once("error", () => {
        clearTimeout(timer);
        reject(new ImapError(o.security === "ssl" ? "Could not make a secure connection to the IMAP server" : "Could not reach the IMAP server", "network"));
      });
    });
    const c = new ImapClient(socket, timeoutMs);
    const greeting = await c.next(timeoutMs);
    if (greeting.status !== "OK" && greeting.status !== "PREAUTH") {
      c.close();
      throw new ImapError("The IMAP server refused the connection", "protocol");
    }
    await c.capability();
    if (o.security === "starttls") {
      if (!c.caps.includes("STARTTLS")) {
        c.close();
        throw new ImapError("The IMAP server does not offer STARTTLS", "protocol");
      }
      await c.run("STARTTLS");
      c.socket.removeAllListeners("data");
      c.socket = tls.connect({ socket: c.socket, servername: o.host, rejectUnauthorized: true, minVersion: "TLSv1.2" });
      c.buf = Buffer.alloc(0);
      c.attach();
      await new Promise<void>((resolve, reject) => {
        c.socket.once("secureConnect", () => resolve());
        c.socket.once("error", () => reject(new ImapError("Could not make a secure connection to the IMAP server", "network")));
      });
      await c.capability();
    }
    return c;
  }

  // Sends one tagged command and returns its untagged data. A NO or BAD answer throws.
  async run(command: string, secret = false, timeoutMs = this.timeoutMs): Promise<Response[]> {
    const tag = `a${++this.n}`;
    this.socket.write(`${tag} ${command}\r\n`);
    const untagged: Response[] = [];
    for (;;) {
      const r = await this.next(timeoutMs);
      if (r.kind === "tagged" && r.tag === tag) {
        if (r.status !== "OK") throw new ImapError(secret ? "The IMAP server refused the sign-in" : "The IMAP server refused a command", secret ? "auth" : "protocol");
        untagged.push(r);
        return untagged;
      }
      if (r.kind === "untagged") untagged.push(r);
    }
  }

  private async capability() {
    this.caps = capabilities(await this.run("CAPABILITY"));
  }

  async login(user: string, pass: string) {
    if (/[\r\n\0]/.test(user + pass)) throw new ImapError("The IMAP server refused the sign-in", "auth");
    if (this.caps.includes("LOGINDISABLED")) {
      if (!this.caps.includes("AUTH=PLAIN")) throw new ImapError("The IMAP server refused the sign-in", "auth");
      const token = Buffer.from(`\0${user}\0${pass}`).toString("base64");
      await this.run(`AUTHENTICATE PLAIN ${token}`, true);
    } else {
      await this.run(`LOGIN ${quote(user)} ${quote(pass)}`, true);
    }
  }

  async list(): Promise<Folder[]> {
    return parseList(await this.run('LIST "" "*"'));
  }

  async select(folder: string): Promise<Selected> {
    return parseSelect(await this.run(`EXAMINE ${quote(folder)}`));
  }

  async searchUids(criteria: string): Promise<number[]> {
    return parseSearch(await this.run(`UID SEARCH ${criteria}`));
  }

  // Fetches whole messages (first maxBytes each) without setting \Seen.
  async fetchMessages(uids: number[], maxBytes = 262_144): Promise<Fetched[]> {
    if (uids.length === 0) return [];
    const res = await this.run(`UID FETCH ${uids.join(",")} (UID INTERNALDATE BODY.PEEK[]<0.${maxBytes}>)`, false, this.timeoutMs * 2);
    return res.map(parseFetch).filter((f): f is Fetched => !!f && f.uid !== null && f.body !== null);
  }

  // Holds IDLE until the callback says stop or maxMs passes. Calls onChange when the server reports new mail.
  async idle(onChange: () => void, maxMs: number, shouldStop: () => boolean = () => false) {
    const tag = `a${++this.n}`;
    this.socket.write(`${tag} IDLE\r\n`);
    const first = await this.next(this.timeoutMs);
    if (first.kind !== "continuation") throw new ImapError("The IMAP server does not support IDLE", "protocol");
    const until = Date.now() + maxMs;
    while (Date.now() < until && !shouldStop()) {
      try {
        const r = await this.next(Math.min(5_000, until - Date.now()));
        if (r.kind === "untagged" && r.tokens.length >= 2 && r.tokens[1].t === "atom" && r.tokens[1].v.toUpperCase() === "EXISTS") onChange();
        if (r.kind === "untagged" && r.status === "BYE") throw new ImapError("The IMAP connection was lost", "network");
      } catch (e) {
        if (e instanceof ImapError && e.message.includes("in time")) continue;
        throw e;
      }
    }
    this.socket.write("DONE\r\n");
    for (;;) {
      const r = await this.next(this.timeoutMs);
      if (r.kind === "tagged" && r.tag === tag) return;
    }
  }

  close() {
    try {
      this.socket.destroy();
    } catch {
      // Already closed.
    }
  }

  async logout() {
    try {
      await this.run("LOGOUT", false, 3_000);
    } catch {
      // The server may close first.
    }
    this.close();
  }
}
