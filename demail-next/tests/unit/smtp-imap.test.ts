import { describe, expect, test } from "vitest";
import { PRESETS, presetById, securityForPort } from "@/lib/mail/smtp/presets";
import { isAcceptableHostName, resolvePublicHost } from "@/lib/mail/smtp/hosts";
import { classifySmtpError, envelopeOf, transportOptions } from "@/lib/mail/smtp/transport";
import { buildMime } from "@/lib/mail/mime";
import { newestUids, parseCursor, planFolder, serializeCursor, takeUids } from "@/lib/mail/imap/cursor";
import { capabilities, parseFetch, parseList, parseResponse, parseSearch, parseSelect, pickSpamFolder, splitResponses } from "@/lib/mail/imap/parse";
import { decodeWords, parseMessage } from "@/lib/mail/imap/message";
import { toInbound } from "@/lib/mail/imap/inbound";

describe("presets", () => {
  test("every named preset has TLS servers and a known port rule", () => {
    for (const p of PRESETS.filter((x) => x.id !== "generic")) {
      expect(p.smtp.host).toMatch(/\./);
      if (p.id === "resend") {
        expect(p.imap).toBeNull();
        expect(p.smtpUsername).toBe("resend");
      } else {
        expect(p.imap?.host).toMatch(/\./);
        expect(p.imap?.port).toBe(993);
      }
      expect(securityForPort(p.smtp.port)).toBe(p.smtp.security);
    }
    expect(presetById("icloud")?.smtp).toEqual({ host: "smtp.mail.me.com", port: 587, security: "starttls" });
    expect(presetById("generic")?.smtp.host).toBe("");
    expect(PRESETS.map((p) => p.id)).toEqual(["resend", "gmail", "zoho", "zoho-own-eu", "zoho-own", "yahoo", "fastmail", "icloud", "generic"]);
  });
});

describe("host safety", () => {
  test("refuses private, loopback, link-local and local names", () => {
    for (const h of ["localhost", "127.0.0.1", "10.0.0.5", "192.168.1.1", "169.254.1.1", "::1", "[fe80::1]", "mail.local", "db.internal", "intranet", "127.1", "a b.com", "evil.com/x", "", "user@host.com"]) {
      expect(isAcceptableHostName(h), h).toBe(false);
    }
    for (const h of ["smtp.zoho.com", "IMAP.Fastmail.com", "8.8.8.8"]) expect(isAcceptableHostName(h), h).toBe(true);
  });
  test("resolution must be all public", async () => {
    expect(await resolvePublicHost("mail.example.com", async () => ["93.184.216.34"])).toBe("93.184.216.34");
    await expect(resolvePublicHost("mail.example.com", async () => ["93.184.216.34", "10.0.0.1"])).rejects.toThrow();
    await expect(resolvePublicHost("mail.example.com", async () => ["::ffff:127.0.0.1"])).rejects.toThrow();
    await expect(resolvePublicHost("mail.example.com", async () => [])).rejects.toThrow();
    await expect(resolvePublicHost("localhost", async () => ["8.8.8.8"])).rejects.toThrow();
  });
});

describe("smtp send", () => {
  const login = { host: "smtp.zoho.com", port: 465, security: "ssl" as const, username: "u", password: "p" };
  test("connects to the checked IP and verifies the real name", () => {
    const o = transportOptions(login, "1.2.3.4");
    expect(o).toMatchObject({ host: "1.2.3.4", secure: true, requireTLS: false, tls: { servername: "smtp.zoho.com", rejectUnauthorized: true } });
    expect(transportOptions({ ...login, port: 587, security: "starttls" }, "1.2.3.4")).toMatchObject({ secure: false, requireTLS: true });
  });
  test("mime keeps threading and unsubscribe headers; envelope uses bare addresses", () => {
    const mail = {
      from: "Ann <ann@example.com>",
      to: "Bob <bob@example.org>",
      subject: "Re: Hello",
      text: "hi",
      unsubscribeUrl: "https://x/u",
      oneClickUrl: "https://x/o",
      idempotencyKey: "k",
      thread: { providerThreadId: "<root@example.com>", inReplyToRfcId: "<last@example.org>", references: ["<root@example.com>", "<last@example.org>"] },
    };
    const { raw, messageId } = buildMime(mail, "example.com");
    expect(raw).toContain("In-Reply-To: <last@example.org>");
    expect(raw).toContain("References: <root@example.com> <last@example.org>");
    expect(raw).toContain("List-Unsubscribe: <https://x/o>");
    expect(raw).toContain(`Message-ID: ${messageId}`);
    expect(envelopeOf(mail)).toEqual({ from: "ann@example.com", to: ["bob@example.org"] });
  });
  test("error classification", () => {
    expect(classifySmtpError({ code: "EAUTH", responseCode: 535 })).toEqual({ kind: "auth" });
    expect(classifySmtpError({ responseCode: 550 })).toMatchObject({ ok: false, retryable: false });
    expect(classifySmtpError({ responseCode: 451 })).toMatchObject({ ok: false, retryable: true });
    expect(classifySmtpError({ code: "ETIMEDOUT" })).toMatchObject({ ok: false, retryable: true });
  });
});

describe("uid cursor", () => {
  test("first run records the end of the folder and reads nothing", () => {
    expect(planFolder(undefined, 7, 101)).toEqual({ mode: "baseline", cursor: { validity: 7, uid: 100 } });
  });
  test("normal run reads above the stored uid", () => {
    expect(planFolder({ validity: 7, uid: 100 }, 7, 105)).toMatchObject({ mode: "range", from: 101 });
  });
  test("changed UIDVALIDITY looks back once and resets", () => {
    expect(planFolder({ validity: 7, uid: 100 }, 8, 50)).toEqual({ mode: "since", cursor: { validity: 8, uid: 49 } });
  });
  test("takeUids ignores the n:* echo, caps and advances to the last taken", () => {
    expect(takeUids([100], 100, 10)).toEqual({ uids: [], uid: 100, capped: false });
    expect(takeUids([105, 101, 103, 101, 102], 100, 3)).toEqual({ uids: [101, 102, 103], uid: 103, capped: true });
    expect(newestUids([5, 1, 9, 3], 2)).toEqual([5, 9]);
  });
  test("cursor round trip and bad input", () => {
    const c = { v: 1 as const, f: { INBOX: { validity: 1, uid: 4 } } };
    expect(parseCursor(serializeCursor(c))).toEqual(c);
    expect(parseCursor("not json")).toEqual({ v: 1, f: {} });
    expect(parseCursor("")).toEqual({ v: 1, f: {} });
  });
});

const crlf = (s: string) => s.replace(/\n/g, "\r\n");
const MAIL = crlf(`From: =?UTF-8?B?w4Fkw6Ft?= <adam@example.org>
To: ann@example.com
Subject: =?UTF-8?Q?Re=3A_K=C3=A9rd=C3=A9s?=
Message-ID: <reply1@example.org>
In-Reply-To: <last@example.com>
References: <root@example.com> <last@example.com>
Date: Tue, 25 Nov 2025 10:00:00 +0000
Content-Type: multipart/alternative; boundary="b1"

--b1
Content-Type: text/plain; charset=utf-8
Content-Transfer-Encoding: quoted-printable

Sz=C3=A9p napot!
--b1
Content-Type: text/html; charset=utf-8

<p>Szep napot!</p>
--b1--
`);

describe("imap parsing", () => {
  test("splits responses around literals", () => {
    const body = "Subject: hi\r\n\r\nbody";
    const wire = Buffer.from(`* 1 FETCH (UID 9 BODY[] {${body.length}}\r\n${body})\r\na1 OK done\r\n* 2 EXI`);
    const { responses, rest } = splitResponses(wire);
    expect(responses).toHaveLength(2);
    expect(rest.toString()).toBe("* 2 EXI");
    const f = parseFetch(parseResponse(responses[0]));
    expect(f).toMatchObject({ seq: 1, uid: 9 });
    expect(f?.body?.toString()).toBe(body);
  });
  test("fetch with flags, internal date and a literal that contains parentheses and CRLF", () => {
    const body = "A: (b)\r\n)\r\n";
    const r = parseResponse(Buffer.from(`* 3 FETCH (UID 12 FLAGS (\\Seen \\Answered) INTERNALDATE "25-Nov-2025 10:00:00 +0000" BODY[]<0> {${body.length}}\r\n${body})`));
    const f = parseFetch(r);
    expect(f).toMatchObject({ uid: 12, flags: ["\\Seen", "\\Answered"], internalDate: "25-Nov-2025 10:00:00 +0000" });
    expect(f?.body?.toString()).toBe(body);
  });
  test("tagged status, codes, search, select, list, capability", () => {
    expect(parseResponse(Buffer.from("a2 NO [AUTHENTICATIONFAILED] Invalid credentials"))).toMatchObject({ kind: "tagged", tag: "a2", status: "NO", code: "AUTHENTICATIONFAILED" });
    expect(parseResponse(Buffer.from("+ idling"))).toMatchObject({ kind: "continuation" });
    expect(parseSearch([parseResponse(Buffer.from("* SEARCH 4 9 12"))])).toEqual([4, 9, 12]);
    expect(parseSearch([parseResponse(Buffer.from('* ESEARCH (TAG "a3") UID ALL 4,9:11'))])).toEqual([4, 9, 10, 11]);
    const sel = parseSelect(["* 17 EXISTS", "* OK [UIDVALIDITY 3857529045] ok", "* OK [UIDNEXT 4392] ok", "a1 OK [READ-ONLY] done"].map((l) => parseResponse(Buffer.from(l))));
    expect(sel).toEqual({ exists: 17, uidValidity: 3857529045, uidNext: 4392 });
    const folders = parseList(['* LIST (\\HasNoChildren) "/" "INBOX"', '* LIST (\\HasNoChildren \\Junk) "/" "Bulk Mail"', '* LIST () "/" Archive'].map((l) => parseResponse(Buffer.from(l))));
    expect(folders).toEqual([
      { name: "INBOX", attrs: ["\\hasnochildren"] },
      { name: "Bulk Mail", attrs: ["\\hasnochildren", "\\junk"] },
      { name: "Archive", attrs: [] },
    ]);
    expect(pickSpamFolder(folders, null)).toBe("Bulk Mail");
    expect(pickSpamFolder(folders, "archive")).toBe("Archive");
    expect(pickSpamFolder([{ name: "Spam", attrs: [] }], null)).toBe("Spam");
    expect(pickSpamFolder([{ name: "INBOX", attrs: [] }], "Junk")).toBeNull();
    expect(capabilities([parseResponse(Buffer.from("* CAPABILITY IMAP4rev1 STARTTLS AUTH=PLAIN LOGINDISABLED"))])).toEqual(["IMAP4REV1", "STARTTLS", "AUTH=PLAIN", "LOGINDISABLED"]);
  });
});

describe("inbound message", () => {
  test("decodes words and picks plain text from a multipart message", () => {
    expect(decodeWords("=?UTF-8?B?w4Fkw6Ft?= <a@b.c>")).toBe("Ádám <a@b.c>");
    const p = parseMessage(Buffer.from(MAIL));
    expect(p.text?.trim()).toBe("Szép napot!");
    expect(p.html).toContain("Szep");
  });
  test("maps to Inbound with the root Message-ID as thread id", () => {
    const m = toInbound("INBOX", 3, { seq: 1, uid: 42, flags: [], internalDate: null, body: Buffer.from(MAIL) });
    expect(m).toMatchObject({
      providerMessageId: "INBOX:3:42",
      providerThreadId: "<root@example.com>",
      rfcMessageId: "<reply1@example.org>",
      inReplyTo: "<last@example.com>",
      fromEmail: "adam@example.org",
      fromName: "Ádám",
      subject: "Re: Kérdés",
    });
    expect(m?.sentAt.toISOString()).toBe("2025-11-25T10:00:00.000Z");
  });
  test("a message without references threads on its In-Reply-To, then itself", () => {
    const one = crlf("From: a@b.co\nIn-Reply-To: <x@y.z>\nMessage-ID: <m@b.co>\nSubject: s\n\nhello");
    expect(toInbound("Spam", 1, { seq: 1, uid: 1, flags: [], internalDate: null, body: Buffer.from(one) })?.providerThreadId).toBe("<x@y.z>");
    const two = crlf("From: a@b.co\nMessage-ID: <m@b.co>\nSubject: s\n\nhello");
    expect(toInbound("Spam", 1, { seq: 1, uid: 1, flags: [], internalDate: null, body: Buffer.from(two) })?.providerThreadId).toBe("<m@b.co>");
  });
});
