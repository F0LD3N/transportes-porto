import { NextResponse } from "next/server";

const COUNTER_KEY = "transportes_porto:visits";
const ABACUS_BASE = "https://abacus.jasoncameron.dev";
const ABACUS_NAMESPACE = "transportes-porto-live";
const ABACUS_KEY = "visits";
const FETCH_TIMEOUT_MS = 5_000;

let fallbackCount = 1;

function getKvConfig(): { url: string; token: string } | null {
  const url =
    process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
  const token =
    process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
  if (url && token) {
    return { url: url.replace(/\/$/, ""), token };
  }
  return null;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      cache: "no-store",
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function readCount(): Promise<number> {
  const kv = getKvConfig();
  if (kv) {
    try {
      const res = await fetchWithTimeout(`${kv.url}/get/${COUNTER_KEY}`, {
        headers: { Authorization: `Bearer ${kv.token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as { result?: string | number | null };
        const n = Number(data.result);
        if (Number.isFinite(n) && n >= 0) {
          fallbackCount = Math.max(fallbackCount, n);
          return n;
        }
      }
    } catch {
      // Fall through
    }
  }

  try {
    const res = await fetchWithTimeout(
      `${ABACUS_BASE}/get/${ABACUS_NAMESPACE}/${ABACUS_KEY}`,
      {
        headers: { Accept: "application/json" },
      }
    );
    if (res.ok) {
      const data = (await res.json()) as { value?: number };
      if (
        typeof data.value === "number" &&
        Number.isFinite(data.value) &&
        data.value > 0
      ) {
        fallbackCount = Math.max(fallbackCount, data.value);
        return data.value;
      }
    }
  } catch {
    // Fall through to in-memory fallback
  }

  return fallbackCount;
}

async function incrementCount(): Promise<number> {
  const kv = getKvConfig();
  if (kv) {
    try {
      const res = await fetchWithTimeout(`${kv.url}/incr/${COUNTER_KEY}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${kv.token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as { result?: string | number | null };
        const n = Number(data.result);
        if (Number.isFinite(n) && n > 0) {
          fallbackCount = Math.max(fallbackCount, n);
          return n;
        }
      }
    } catch {
      // Fall through
    }
  }

  try {
    const res = await fetchWithTimeout(
      `${ABACUS_BASE}/hit/${ABACUS_NAMESPACE}/${ABACUS_KEY}`,
      {
        headers: { Accept: "application/json" },
      }
    );
    if (res.ok) {
      const data = (await res.json()) as { value?: number };
      if (
        typeof data.value === "number" &&
        Number.isFinite(data.value) &&
        data.value > 0
      ) {
        fallbackCount = Math.max(fallbackCount, data.value);
        return data.value;
      }
    }
  } catch {
    // Fall through to in-memory fallback
  }

  fallbackCount += 1;
  return fallbackCount;
}

export async function GET() {
  const count = await readCount();
  return NextResponse.json(
    { count },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}

export async function POST() {
  const count = await incrementCount();
  return NextResponse.json(
    { count },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
