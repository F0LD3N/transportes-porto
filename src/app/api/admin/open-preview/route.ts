import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  ADMIN_COOKIE_NAME,
  getAdminNoCacheHeaders,
  getStagingPreviewBaseUrl,
  sanitizePreviewPath,
  verifySessionToken,
} from "@/lib/admin-auth";

export async function GET(request: Request) {
  const store = await cookies();
  const token = store.get(ADMIN_COOKIE_NAME)?.value;
  if (!verifySessionToken(token)) {
    return NextResponse.json(
      { error: "Não autenticado." },
      { status: 401, headers: getAdminNoCacheHeaders() }
    );
  }

  const reqUrl = new URL(request.url);
  const safePath = sanitizePreviewPath(reqUrl.searchParams.get("path"));
  const embed = reqUrl.searchParams.get("embed") === "1";

  const targetUrl = new URL(safePath, `${getStagingPreviewBaseUrl()}/`);
  const bypassSecret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  if (bypassSecret) {
    targetUrl.searchParams.set("x-vercel-protection-bypass", bypassSecret);
    targetUrl.searchParams.set(
      "x-vercel-set-bypass-cookie",
      embed ? "samesitenone" : "true"
    );
  }

  return NextResponse.redirect(targetUrl.toString(), {
    status: 307,
    headers: getAdminNoCacheHeaders(),
  });
}
