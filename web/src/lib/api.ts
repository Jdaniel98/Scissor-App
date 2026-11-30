import createClient from "openapi-fetch";
import type { components, paths } from "./api/schema";

type Schemas = components["schemas"];
export type Link = Schemas["Link"];
export type OwnedLink = Schemas["OwnedLink"];
export type CreatedLink = Schemas["CreatedLink"];
export type Me = Schemas["Me"];
export type LinkStats = Schemas["LinkStats"];
export type LinkSort = NonNullable<paths["/api/v1/links"]["get"]["parameters"]["query"]>["sort"];

// Same origin as the pages: FastAPI serves both, and the session cookie rides along.
export const api = createClient<paths>({ baseUrl: "", credentials: "same-origin" });

export type FieldError = { field: string; message: string };

/** Every API error has this shape: {"error": {"code", "message", "fields"?}}. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: FieldError[] = [],
  ) {
    super(message);
  }

  fieldMessage(name: string): string | undefined {
    return this.fields.find((f) => f.field === name)?.message;
  }
}

type Result<T> = { data?: T; error?: unknown; response: Response };

/** Return the data, or throw an ApiError built from the API's error body. */
export function unwrap<T>({ data, error, response }: Result<T>): T {
  if (response.ok) return data as T;
  const body = (error ?? {}) as { error?: { code?: string; message?: string; fields?: FieldError[] } };
  throw new ApiError(
    response.status,
    body.error?.code ?? "error",
    body.error?.message ?? "Something went wrong. Please try again.",
    body.error?.fields ?? [],
  );
}

export function bearer(key: string | null | undefined): HeadersInit | undefined {
  return key ? { Authorization: `Bearer ${key}` } : undefined;
}

export function messageOf(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return "Couldn't reach Scissor. Check your connection and try again.";
}

export function qrUrl(code: string, format: "png" | "svg" = "svg"): string {
  return `/api/v1/links/${encodeURIComponent(code)}/qr?format=${format}`;
}
