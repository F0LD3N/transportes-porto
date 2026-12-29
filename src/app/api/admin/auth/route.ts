import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  ADMIN_COOKIE_NAME,
  ADMIN_SESSION_TTL_SEC,
  createSessionToken,
  getAdminNoCacheHeaders,
  verifyPassword,
  verifySessionToken,
} from "@/lib/admin-auth";

export async function GET() {
  const store = await cookies();
  const token = store.get(ADMIN_COOKIE_NAME)?.value;
  const authenticated = verifySessionToken(token);
  return NextResponse.json(
    { authenticated },
    { status: 200, headers: getAdminNoCacheHeaders() }
  );
}

export async function POST(request: Request) {
  let password = "";
  try {
    const body = (await request.json()) as { password?: unknown };
    if (typeof body.password === "string") {
      password = body.password;
    }
  } catch {
    return NextResponse.json(
      { authenticated: false, error: "Pedido inválido." },
      { status: 400, headers: getAdminNoCacheHeaders() }
    );
  }

  if (!verifyPassword(password)) {
    return NextResponse.json(
      { authenticated: false, error: "Palavra-passe incorreta." },
      { status: 401, headers: getAdminNoCacheHeaders() }
    );
  }

  const token = createSessionToken();
  const res = NextResponse.json(
    { authenticated: true },
    { status: 200, headers: getAdminNoCacheHeaders() }
  );
  res.cookies.set(ADMIN_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ADMIN_SESSION_TTL_SEC,
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json(
    { authenticated: false },
    { status: 200, headers: getAdminNoCacheHeaders() }
  );
  res.cookies.set(ADMIN_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
