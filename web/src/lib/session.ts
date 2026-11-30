"use client";

import { useEffect, useState } from "react";
import { api, type Me } from "./api";

// Set alongside the httpOnly session cookie at sign-in. It holds no secret: it only tells
// pages whether asking /api/v1/me is worth it, so signed-out visitors make no failing call.
const HINT_COOKIE = "scissor_signed_in";

export function hasSessionHint(): boolean {
  return document.cookie.split("; ").some((c) => c.startsWith(`${HINT_COOKIE}=`));
}

function clearSessionHint() {
  document.cookie = `${HINT_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
}

export type Session =
  | { status: "loading"; me: null }
  | { status: "signed-out"; me: null }
  | { status: "signed-in"; me: Me };

let pending: Promise<Me | null> | null = null;

async function fetchMe(): Promise<Me | null> {
  const { data, response } = await api.GET("/api/v1/me");
  if (response.status === 401) {
    clearSessionHint();
    return null;
  }
  return data ?? null;
}

/** The signed-in user, shared by every component on the page. */
export function loadMe(refresh = false): Promise<Me | null> {
  if (!hasSessionHint()) return Promise.resolve(null);
  if (!pending || refresh) pending = fetchMe().catch(() => null);
  return pending;
}

export function useSession(): Session & { refresh: () => void } {
  const [session, setSession] = useState<Session>({ status: "loading", me: null });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let live = true;
    loadMe(version > 0).then((me) => {
      if (!live) return;
      setSession(me ? { status: "signed-in", me } : { status: "signed-out", me: null });
    });
    return () => {
      live = false;
    };
  }, [version]);

  return { ...session, refresh: () => setVersion((v) => v + 1) };
}

export function signInHref(next: string): string {
  return `/login?next=${encodeURIComponent(next)}`;
}
