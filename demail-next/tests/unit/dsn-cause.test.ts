import { describe, expect, test } from "vitest";
import { addressIsFine, classifyDsnCause, enhancedStatusIn, namesAddress, type DsnCause } from "@/lib/deliverability/dsn";

const cases: [string, string, DsnCause][] = [
  ["gmail no such user", "550-5.1.1 The email account that you tried to reach does not exist. Please try double-checking the recipient's email address for typos or unnecessary spaces. https://support.google.com/mail/?p=NoSuchUser", "recipient_invalid"],
  ["postfix user unknown", "smtp; 550 5.1.1 <lead@example.com>: Recipient address rejected: User unknown in virtual mailbox table", "recipient_invalid"],
  ["bare 5.1.1", "5.1.1", "recipient_invalid"],
  ["no such domain", "5.1.2 smtp; 550 5.1.2 Host unknown", "recipient_invalid"],
  ["exchange missing mailbox under 5.4.1", "550 5.4.1 Recipient address rejected: Access denied. AS(201806281) [DB5EUR03FT012.eop-EUR03.prod.protection.outlook.com]", "recipient_invalid"],
  ["exchange resolver", "550 5.1.10 RESOLVER.ADR.RecipientNotFound; Recipient not found by SMTP address lookup", "recipient_invalid"],
  ["gmail disabled", "550 5.2.1 The email account that you tried to reach is disabled.", "recipient_invalid"],
  ["exim unrouteable", "550 Unrouteable address", "recipient_invalid"],
  ["bare recipient rejection", "550 Recipient address rejected", "recipient_invalid"],
  ["permanent code after a quoted deferral", "451 4.7.1 try later, then 550 5.1.1 user unknown", "recipient_invalid"],
  ["deferral quoted after the permanent code", "550 5.1.1 <a@b>: rejected (earlier 451 4.7.1)", "recipient_invalid"],
  ["recipient rejection with a policy tail", "550 5.7.1 Recipient address rejected: policy restriction", "reputation_block"],
  ["recipient rejection while greylisting", "450 Recipient address rejected: Greylisted", "transient"],
  ["sender domain does not exist", "550 5.1.0 Sender domain does not exist", "reputation_block"],
  ["sender address does not exist", "553 sender address does not exist", "reputation_block"],
  ["postfix sender verification", "550 5.7.1 <bounce@sender.example>: Sender address rejected: User unknown in local recipient table", "reputation_block"],
  ["postfix sender domain", "550 5.1.0 <bounce@sender.example>: Sender address rejected: Domain of sender address bounce@sender.example does not exist", "reputation_block"],
  ["envelope sender unknown", "553 MAIL FROM rejected: no such user", "reputation_block"],
  ["spam without a status", "550 Message rejected as spam", "reputation_block"],
  ["gmail blocked", "550-5.7.1 [[IP]] Our system has detected an unusual rate of unsolicited mail originating from your IP address. To protect our users from spam, mail sent from your IP address has been blocked.", "reputation_block"],
  ["microsoft spamhaus", "550 5.7.1 Service unavailable, Client host [[IP]] blocked using Spamhaus. To request removal from this list see https://www.spamhaus.org/query/ip/[IP] (AS3130)", "reputation_block"],
  ["microsoft ip reputation", "550 5.7.1 Unfortunately, messages from [[IP]] weren't sent. Please contact your Internet service provider", "reputation_block"],
  ["gmail unauthenticated", "550-5.7.26 This mail has been blocked because the sender is unauthenticated.", "reputation_block"],
  ["sender address refused", "550 5.1.8 <bounce@localhost>: Sender address rejected", "reputation_block"],
  ["message too large", "552 5.2.3 Message size exceeds fixed maximum message size", "reputation_block"],
  ["mailbox full", "552 5.2.2 Mailbox full", "mailbox_full"],
  ["gmail over quota", "552-5.2.2 The email account that you tried to reach is over quota.", "mailbox_full"],
  ["quota policy names the recipient field", "552 <lead@example.com>: Recipient address rejected: Mailbox full", "mailbox_full"],
  ["system problem", "554 5.3.0 Other mail system problem", "transient"],
  ["routing loop", "554 5.4.6 Routing loop detected", "transient"],
  ["greylisted", "451 4.7.1 Greylisted, try again later", "transient"],
  ["deferred over quota", "452 4.2.2 The email account that you tried to reach is over quota", "transient"],
  ["gmail 550-5.1.1", "550-5.1.1 The email account that you tried to reach does not exist. Please try double-checking the recipient's email address for typos or unnecessary spaces. For more information, go to 550 5.1.1 https://support.google.com/mail/?p=NoSuchUser a1si123 - gsmtp", "recipient_invalid"],
  ["gmail unusual rate without the spam sentence", "550-5.7.1 [[IP]] Our system has detected an unusual rate of unsolicited mail originating from your IP address. 550 5.7.1 https://support.google.com/mail/?p=UnsolicitedIPError - gsmtp", "reputation_block"],
  ["gmail dmarc", "550-5.7.26 Unauthenticated email from example.com is not accepted due to domain's DMARC policy. Please contact the administrator of example.com domain.", "reputation_block"],
  ["outlook 5.5.0 mailbox unavailable", "550 5.5.0 Requested action not taken: mailbox unavailable (S2017062302). [AM4PEPF00025F98.EURPRD83.prod.outlook.com]", "recipient_invalid"],
  ["outlook 5.7.708", "550 5.7.708 Service unavailable. Access denied, traffic not accepted from this IP. For more information please go to http://go.microsoft.com/fwlink/?LinkId=526653 AS(830)", "reputation_block"],
  ["outlook 5.7.511 banned", "550 5.7.511 Access denied, banned sender[[IP]]. To request removal from this list please forward this message to [EMAIL].", "reputation_block"],
  ["spamhaus zen", "554 5.7.1 Service unavailable; Client host [[IP]] blocked using zen.spamhaus.org; https://www.spamhaus.org/query/ip/[IP]", "reputation_block"],
  ["yahoo 5.7.9 policy", "554 5.7.9 Message not accepted for policy reasons. See https://senders.yahooinc.com/error-codes", "reputation_block"],
  ["quota 5.2.2", "552 5.2.2 <[EMAIL]>: user is over quota", "mailbox_full"],
  ["greylist 4.2.1", "450 4.2.1 The user you are trying to contact is receiving mail at a rate that prevents additional messages from being delivered. Please resend your message at a later time.", "transient"],
  ["bare mailbox unavailable", "550 Mailbox unavailable", "recipient_invalid"],
  ["policy code beats weak mailbox wording", "550 5.7.1 mailbox unavailable", "reputation_block"],
  ["bare user unknown", "550 User unknown", "recipient_invalid"],
  ["proofpoint recipient policy", "554 5.7.1 rejected by recipient policy", "reputation_block"],
  ["mimecast anti-spoofing", "550 Rejected by header based Anti-Spoofing policy: [EMAIL] - https://community.mimecast.com/docs/DOC-1369#550", "reputation_block"],
  ["bare blocked without a code", "550 Blocked", "reputation_block"],
  ["bare message rejected", "554 Message rejected", "reputation_block"],
  ["listed on a blocklist", "550 Your IP is listed on bl.example.net", "reputation_block"],
  ["yahoo no such account", "554 delivery error: dd This user doesn't have a yahoo.com account ([EMAIL]) [0] - mta1234.mail.bf1.yahoo.com", "recipient_invalid"],
  ["system status beats weak recipient wording", "554 5.3.4 Recipient address rejected: message too big for system", "transient"],
  ["empty", "", ""],
  ["subject only", "Undelivered Mail Returned to Sender", ""],
  ["bare transaction failure", "554 Transaction failed", ""],
  ["bare 5.4.1", "5.4.1", ""],
  ["bare 550", "550", ""],
  ["undefined status", "5.0.0", ""],
  ["ip address is not a status", "Delivery to [IP] failed", ""],
];

describe("classifyDsnCause", () => {
  test.each(cases)("%s", (_name, text, expected) => {
    expect(classifyDsnCause(text)).toBe(expected);
  });

  test("lowercases dotted uppercase I as Go does", () => {
    expect(classifyDsnCause("İNVALİD RECİPİENT")).toBe("recipient_invalid");
  });

  test.each<DsnCause>(["", "recipient_invalid", "mailbox_full", "reputation_block", "transient"])(
    "interprets cause %j for the address",
    (cause) => {
      expect(addressIsFine(cause)).toBe(["mailbox_full", "reputation_block", "transient"].includes(cause));
      expect(namesAddress(cause)).toBe(cause === "recipient_invalid");
    },
  );
});

describe("enhancedStatusIn", () => {
  test("treats dotted tokens as a whole", () => {
    expect(enhancedStatusIn("Delivery to 5.1.1.25 failed")).toBeUndefined();
  });

  test("skips a long malformed dotted token and finds the next status", () => {
    expect(enhancedStatusIn(`5${".".repeat(50_000)}1.1.25 5.2.2`)).toEqual({ class: 5, subject: 2, detail: 2 });
  });

  test("prefers a specific status to an undefined permanent status", () => {
    expect(enhancedStatusIn("5.0.0 (4.2.2)")).toEqual({ class: 4, subject: 2, detail: 2 });
  });

  test("reads the first specific permanent status", () => {
    expect(enhancedStatusIn("4.7.1 then (5.1.10). Then 5.7.26")).toEqual({ class: 5, subject: 1, detail: 10 });
  });
});
