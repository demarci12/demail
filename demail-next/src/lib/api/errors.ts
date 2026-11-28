import { randomUUID } from "node:crypto";

export type ApiErrorCode =
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "invalid_request"
  | "invalid_cursor"
  | "invalid_limit"
  | "conflict"
  | "idempotency_key_reused"
  | "rate_limited"
  | "internal";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly headers: Record<string, string> = {},
  ) {
    super(message);
  }
}

export const newRequestId = () => `req_${randomUUID().replace(/-/g, "")}`;

// The one error body every route returns.
export function errorBody(code: string, message: string, requestId: string) {
  return { error: { code, message, request_id: requestId } };
}

export function errorResponse(e: ApiError, requestId: string): Response {
  return Response.json(errorBody(e.code, e.message, requestId), { status: e.status, headers: { "x-request-id": requestId, ...e.headers } });
}
