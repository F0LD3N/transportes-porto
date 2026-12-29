import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  ADMIN_COOKIE_NAME,
  getAdminNoCacheHeaders,
  getStagingPreviewBaseUrl,
  verifySessionToken,
} from "@/lib/admin-auth";

const REPO_OWNER = "F0LD3N";
const REPO_NAME = "transportes-porto";
const PROD_BRANCH = "main";
const STAGING_BRANCH = "staging";
const FETCH_TIMEOUT_MS = 5_000;

interface GithubCompareResponse {
  ahead_by?: number;
  behind_by?: number;
  status?: string;
  commits?: Array<{
    sha?: string;
    html_url?: string;
    commit?: {
      message?: string;
      author?: {
        name?: string;
        date?: string;
      };
    };
  }>;
  files?: Array<{
    filename?: string;
    status?: string;
    additions?: number;
    deletions?: number;
  }>;
}

interface GithubStatusResponse {
  state?: string;
  statuses?: Array<{
    context?: string;
    state?: string;
    description?: string;
    target_url?: string;
  }>;
}

interface GithubPullItem {
  number?: number;
  title?: string;
  html_url?: string;
}

async function fetchGitHubJson<T>(url: string): Promise<{ ok: boolean; status: number; data: T | null }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "User-Agent": "transportes-porto-admin/1.0",
    };
    if (process.env.GITHUB_TOKEN) {
      headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    }
    const res = await fetch(url, {
      headers,
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      return { ok: false, status: res.status, data: null };
    }
    const data = (await res.json()) as T;
    return { ok: true, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  } finally {
    clearTimeout(timeout);
  }
}

export async function GET() {
  const store = await cookies();
  const token = store.get(ADMIN_COOKIE_NAME)?.value;
  if (!verifySessionToken(token)) {
    return NextResponse.json(
      { error: "Não autenticado." },
      { status: 401, headers: getAdminNoCacheHeaders() }
    );
  }

  const baseApi = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}`;
  const stagingBaseUrl = getStagingPreviewBaseUrl();
  let stagingHost = stagingBaseUrl;
  try {
    stagingHost = new URL(stagingBaseUrl).hostname;
  } catch {
    // Keep raw fallback
  }

  const [compareRes, statusRes, prRes] = await Promise.all([
    fetchGitHubJson<GithubCompareResponse>(
      `${baseApi}/compare/${PROD_BRANCH}...${STAGING_BRANCH}`
    ),
    fetchGitHubJson<GithubStatusResponse>(
      `${baseApi}/commits/${STAGING_BRANCH}/status`
    ),
    fetchGitHubJson<GithubPullItem[]>(
      `${baseApi}/pulls?state=open&head=${REPO_OWNER}:${STAGING_BRANCH}&base=${PROD_BRANCH}`
    ),
  ]);

  const compareMissing = !compareRes.ok && compareRes.status === 404;
  const rawCommits = compareRes.data?.commits ?? [];
  const commits = rawCommits
    .slice(-15)
    .reverse()
    .map((c) => {
      const fullMsg = c.commit?.message ?? "";
      return {
        sha: (c.sha ?? "").slice(0, 7),
        message: fullMsg.split("\n")[0] || "(sem mensagem)",
        date: c.commit?.author?.date ?? "",
        author: c.commit?.author?.name ?? "Desconhecido",
        url: c.html_url ?? "",
      };
    });

  const rawFiles = compareRes.data?.files ?? [];
  const files = rawFiles.slice(0, 50).map((f) => ({
    filename: f.filename ?? "",
    status: f.status ?? "modified",
    additions: f.additions ?? 0,
    deletions: f.deletions ?? 0,
  }));

  const vercelStatus =
    statusRes.data?.statuses?.find((s) =>
      (s.context ?? "").toLowerCase().includes("vercel")
    ) ?? null;

  const deploy = vercelStatus
    ? {
        state: vercelStatus.state ?? "unknown",
        description: vercelStatus.description ?? "",
        inspectorUrl: vercelStatus.target_url ?? "",
      }
    : compareMissing
      ? {
          state: "missing",
          description: "Branch staging ainda não encontrada no GitHub.",
          inspectorUrl: "",
        }
      : {
          state: statusRes.data?.state ?? "unknown",
          description: statusRes.ok
            ? "A aguardar estado do deploy Vercel."
            : "Não foi possível consultar o estado no GitHub.",
          inspectorUrl: "",
        };

  const openPr = prRes.ok && Array.isArray(prRes.data) ? prRes.data[0] : null;
  const publishPrUrl =
    openPr?.html_url ||
    `https://github.com/${REPO_OWNER}/${REPO_NAME}/compare/${PROD_BRANCH}...${STAGING_BRANCH}?expand=1`;

  return NextResponse.json(
    {
      productionBranch: PROD_BRANCH,
      stagingBranch: STAGING_BRANCH,
      aheadBy: compareRes.data?.ahead_by ?? 0,
      behindBy: compareRes.data?.behind_by ?? 0,
      compareStatus: compareMissing
        ? "missing"
        : compareRes.data?.status ?? (compareRes.ok ? "unknown" : "error"),
      commits,
      files,
      totalFiles: rawFiles.length,
      deploy,
      previewAvailable: Boolean(process.env.VERCEL_AUTOMATION_BYPASS_SECRET),
      stagingHost,
      openPreviewPath: "/api/admin/open-preview",
      publishPrUrl,
      openPrNumber: openPr?.number ?? null,
      fetchedAt: new Date().toISOString(),
    },
    { status: 200, headers: getAdminNoCacheHeaders() }
  );
}
