import { lookup } from "node:dns/promises";
import type { LookupAddress } from "node:dns";
import { EventEmitter } from "node:events";
import { request, type RequestOptions } from "node:https";
import { afterEach, describe, expect, test, vi } from "vitest";
import { postWebhook } from "@/lib/webhooks/transport";

vi.mock("node:dns/promises", () => ({ lookup: vi.fn() }));
vi.mock("node:https", () => ({ request: vi.fn() }));

const TARGET = "https://hooks.example.com:8443/webhook/";
const BODY = '{"message":"árvíz"}';
const HEADERS = { "demail-signature": "test-signature", "content-type": "application/json" };

function captureRequest() {
  const req = Object.assign(new EventEmitter(), { end: vi.fn() });
  const mocked = vi.mocked(request).mockReturnValue(req as unknown as ReturnType<typeof request>);
  return { req, mocked };
}

afterEach(() => vi.resetAllMocks());

describe("pinned webhook transport", () => {
  test("preserves request authority, path and signed bytes and returns a redirect status as received", async () => {
    const { req, mocked } = captureRequest();
    const delivery = postWebhook(TARGET, HEADERS, BODY, 10_000);
    const [target, options, respond] = mocked.mock.calls[0];
    expect(String(target)).toBe(TARGET);
    expect(options).toMatchObject({ method: "POST", agent: false, rejectUnauthorized: true, headers: { ...HEADERS, "content-length": Buffer.byteLength(BODY) } });
    expect(req.end).toHaveBeenCalledExactlyOnceWith(BODY);
    expect(lookup).not.toHaveBeenCalled();

    const address = "93.184.216.34";
    const lookupAll = vi.mocked<(hostname: string, options: { all: true }) => Promise<LookupAddress[]>>(lookup);
    lookupAll.mockResolvedValueOnce([{ address, family: 4 }]);
    const pinned = (options as RequestOptions).lookup!;
    const resolved = await new Promise((resolve) => pinned("hooks.example.com", { all: true }, (...result) => resolve(result)));
    expect(lookup).toHaveBeenCalledExactlyOnceWith("hooks.example.com", { all: true });
    expect(resolved).toEqual([null, [{ address, family: 4 }]]);

    const response = { statusCode: 307, destroy: vi.fn() };
    respond!(response as unknown as Parameters<NonNullable<typeof respond>>[0]);
    await expect(delivery).resolves.toBe(307);
    expect(response.destroy).toHaveBeenCalledOnce();
    expect(mocked).toHaveBeenCalledOnce();
  });

  test("validates IP literals before opening an HTTPS request", async () => {
    const { mocked } = captureRequest();
    await expect(postWebhook("https://127.0.0.1/webhook", HEADERS, BODY, 10_000)).rejects.toThrow(/public host/);
    expect(mocked).not.toHaveBeenCalled();
  });

  test("hides network error details from delivery history", async () => {
    const { req } = captureRequest();
    const delivery = postWebhook(TARGET, HEADERS, BODY, 10_000);
    req.emit("error", new Error("network error details"));
    await expect(delivery).rejects.toThrow("Webhook connection failed.");
  });
});
