"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  Loader2,
  Lock,
  LogOut,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from "lucide-react";

interface AdminCommit {
  sha: string;
  message: string;
  date: string;
  author: string;
  url: string;
}

interface AdminFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
}

interface AdminStatusPayload {
  productionBranch: string;
  stagingBranch: string;
  aheadBy: number;
  behindBy: number;
  compareStatus: string;
  commits: AdminCommit[];
  files: AdminFile[];
  totalFiles: number;
  deploy: {
    state: string;
    description: string;
    inspectorUrl: string;
  };
  previewAvailable: boolean;
  stagingHost: string;
  openPreviewPath: string;
  publishPrUrl: string;
  openPrNumber: number | null;
  fetchedAt: string;
}

const QUICK_LINKS = [
  { label: "Metro", path: "/?mode=metro" },
  { label: "STCP (Limpo)", path: "/?mode=stcp" },
  { label: "STCP Linha 907", path: "/?mode=stcp&line=907" },
  { label: "UNIR (Limpo)", path: "/?mode=unir" },
  { label: "UNIR Linha 5001", path: "/?mode=unir&line=5001" },
];

function formatDatePt(iso: string): string {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("pt-PT", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Europe/Lisbon",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export default function AdminConsole() {
  const [authState, setAuthState] = useState<
    "checking" | "unauthenticated" | "authenticated"
  >("checking");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [status, setStatus] = useState<AdminStatusPayload | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<"preview" | "changes">("preview");
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [previewPath, setPreviewPath] = useState("/?mode=unir");
  const [pathDraft, setPathDraft] = useState("/?mode=unir");
  const [iframeNonce, setIframeNonce] = useState(0);
  const [showFiles, setShowFiles] = useState(true);

  const fetchStatus = useCallback(async () => {
    setLoadingStatus(true);
    setStatusError(null);
    try {
      const res = await fetch("/api/admin/status", { cache: "no-store" });
      if (res.status === 401) {
        setAuthState("unauthenticated");
        setStatus(null);
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as AdminStatusPayload;
      setStatus(data);
    } catch {
      setStatusError("Não foi possível atualizar o estado da build de testes.");
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/auth", { cache: "no-store" })
      .then((res) => res.json() as Promise<{ authenticated?: boolean }>)
      .then((data) => {
        if (cancelled) return;
        if (data.authenticated) {
          setAuthState("authenticated");
          void fetchStatus();
        } else {
          setAuthState("unauthenticated");
        }
      })
      .catch(() => {
        if (!cancelled) setAuthState("unauthenticated");
      });
    return () => {
      cancelled = true;
    };
  }, [fetchStatus]);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoggingIn(true);
    try {
      const res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        setLoginError(body?.error ?? "Palavra-passe incorreta.");
        return;
      }
      setPassword("");
      setAuthState("authenticated");
      await fetchStatus();
    } catch {
      setLoginError("Erro de ligação. Tenta novamente.");
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/admin/auth", { method: "DELETE" }).catch(() => {});
    setStatus(null);
    setPassword("");
    setAuthState("unauthenticated");
  };

  const applyPreviewPath = (raw: string) => {
    const clean = raw.trim().startsWith("/") ? raw.trim() : `/${raw.trim()}`;
    setPreviewPath(clean);
    setPathDraft(clean);
    setIframeNonce((n) => n + 1);
    setActiveTab("preview");
  };

  if (authState === "checking") {
    return (
      <main className="flex h-[100dvh] w-full items-center justify-center bg-slate-950 text-slate-200">
        <div className="flex items-center gap-2.5 text-sm font-medium">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
          <span>A verificar sessão…</span>
        </div>
      </main>
    );
  }

  if (authState === "unauthenticated") {
    return (
      <main className="flex h-[100dvh] w-full items-center justify-center overflow-y-auto bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 px-4 py-10 text-slate-100">
        <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-white/5 p-7 shadow-2xl shadow-black/50 backdrop-blur-xl">
          <div className="mb-6 flex flex-col items-center text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 ring-1 ring-emerald-400/30">
              <Lock className="h-6 w-6 text-emerald-400" />
            </div>
            <h1 className="text-xl font-bold tracking-tight">
              Área de Administração
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              Transportes do Porto — Build de Testes
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label
                htmlFor="admin-password"
                className="mb-1.5 block text-xs font-semibold text-slate-300"
              >
                Palavra-passe
              </label>
              <input
                id="admin-password"
                type="password"
                autoFocus
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Introduz a palavra-passe"
                className="h-11 w-full rounded-xl border border-white/10 bg-slate-900/90 px-3.5 text-sm text-white outline-none placeholder:text-slate-500 focus:border-emerald-400/70 focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>

            {loginError && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>{loginError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loggingIn || password.length === 0}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loggingIn ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>A validar…</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4" />
                  <span>Entrar</span>
                </>
              )}
            </button>
          </form>

          <div className="mt-6 border-t border-white/10 pt-4 text-center">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 transition hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Voltar à app pública</span>
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const deployState = status?.deploy.state ?? "unknown";
  const deployBadge =
    deployState === "success"
      ? {
          label: "Pronto",
          cls: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
          icon: <CheckCircle2 className="h-3.5 w-3.5" />,
        }
      : deployState === "pending"
        ? {
            label: "A compilar",
            cls: "border-amber-500/30 bg-amber-500/15 text-amber-300",
            icon: <Clock className="h-3.5 w-3.5 animate-pulse" />,
          }
        : deployState === "failure" || deployState === "error"
          ? {
              label: "Erro no deploy",
              cls: "border-rose-500/30 bg-rose-500/15 text-rose-300",
              icon: <AlertTriangle className="h-3.5 w-3.5" />,
            }
          : {
              label: deployState === "missing" ? "Sem branch" : "A verificar",
              cls: "border-slate-500/30 bg-slate-500/15 text-slate-300",
              icon: <Clock className="h-3.5 w-3.5" />,
            };

  const fullOpenHref = `/api/admin/open-preview?path=${encodeURIComponent(previewPath)}`;
  const iframeSrc = `/api/admin/open-preview?embed=1&path=${encodeURIComponent(previewPath)}&_n=${iframeNonce}`;

  return (
    <div className="h-[100dvh] w-full overflow-y-auto bg-slate-950 text-slate-100">
      <div className="mx-auto flex min-h-full w-full max-w-6xl flex-col gap-4 px-4 py-4 sm:px-6 sm:py-6">
        {/* Top Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-900/90 px-4 py-3 backdrop-blur-xl">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 ring-1 ring-emerald-400/30">
              <ShieldCheck className="h-5 w-5 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-base font-bold tracking-tight">
                  Admin · Build de Testes
                </h1>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${deployBadge.cls}`}
                >
                  {deployBadge.icon}
                  <span>{deployBadge.label}</span>
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1 font-mono">
                  <GitBranch className="h-3 w-3" />
                  {status?.stagingBranch ?? "staging"} →{" "}
                  {status?.productionBranch ?? "main"}
                </span>
                {status?.stagingHost && (
                  <span className="hidden truncate font-mono text-slate-500 sm:inline">
                    · {status.stagingHost}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchStatus()}
              disabled={loadingStatus}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-slate-800 px-3 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingStatus ? "animate-spin" : ""}`}
              />
              <span className="hidden sm:inline">Atualizar</span>
            </button>
            <Link
              href="/"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-slate-800 px-3 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
            >
              <span>Ver Produção</span>
              <ExternalLink className="h-3 w-3 opacity-70" />
            </Link>
            <button
              type="button"
              onClick={() => void handleLogout()}
              title="Terminar sessão"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-slate-800/80 px-3 text-xs font-semibold text-slate-300 transition hover:bg-rose-500/20 hover:text-rose-200"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </header>

        {statusError && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{statusError}</span>
          </div>
        )}

        {/* Primary CTA Hero */}
        <section className="flex flex-col gap-3 rounded-2xl border border-emerald-500/20 bg-gradient-to-br from-emerald-950/40 via-slate-900 to-slate-900 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                Pré-visualização isolada
              </div>
              <p className="mt-0.5 text-xs text-slate-300 sm:text-sm">
                Testa todas as alterações pendentes antes de publicar para o
                público em{" "}
                <span className="font-mono text-white">
                  transportes-porto.vercel.app
                </span>
                .
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={fullOpenHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 active:scale-[0.99] sm:text-sm"
              >
                <span>Abrir Build de Testes (Ecrã Inteiro)</span>
                <ExternalLink className="h-4 w-4" />
              </a>
              <a
                href={
                  status?.publishPrUrl ??
                  "https://github.com/F0LD3N/transportes-porto/compare/main...staging?expand=1"
                }
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3.5 text-xs font-semibold text-white transition hover:bg-white/10"
              >
                <GitPullRequest className="h-4 w-4 text-sky-400" />
                <span>
                  {status?.openPrNumber
                    ? `Publicar PR #${status.openPrNumber}`
                    : "Publicar para Produção (PR GitHub)"}
                </span>
              </a>
            </div>
          </div>

          {status && !status.previewAvailable && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11.5px] text-amber-200">
              Nota: <code className="font-mono">VERCEL_AUTOMATION_BYPASS_SECRET</code>{" "}
              não está configurado neste ambiente; ao abrir a preview em
              produção pode ser pedido login Vercel.
            </div>
          )}

          {/* Quick deep-links */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="mr-1 text-[11px] font-medium text-slate-400">
              Atalhos:
            </span>
            {QUICK_LINKS.map((item) => {
              const isSelected = previewPath === item.path;
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => applyPreviewPath(item.path)}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                    isSelected
                      ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-200"
                      : "border-white/10 bg-slate-800/80 text-slate-300 hover:border-white/25 hover:text-white"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Tabs */}
        <div className="flex items-center justify-between gap-2 border-b border-white/10">
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => setActiveTab("preview")}
              className={`border-b-2 px-3 py-2 text-xs font-bold transition sm:text-sm ${
                activeTab === "preview"
                  ? "border-emerald-400 text-emerald-300"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              Pré-visualização ao Vivo
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("changes")}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-bold transition sm:text-sm ${
                activeTab === "changes"
                  ? "border-emerald-400 text-emerald-300"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              <span>Alterações Pendentes</span>
              {status && (
                <span className="rounded-full bg-white/10 px-1.5 py-0.5 font-mono text-[10px] tabular-nums">
                  {status.aheadBy}
                </span>
              )}
            </button>
          </div>
          {status?.deploy.inspectorUrl && (
            <a
              href={status.deploy.inspectorUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden items-center gap-1 pb-2 text-[11px] font-medium text-slate-400 hover:text-white sm:inline-flex"
            >
              <span>Logs Vercel</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>

        {/* Tab 1: Embedded Live Preview */}
        {activeTab === "preview" && (
          <section className="flex flex-1 flex-col gap-2.5">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-slate-900 p-2">
              <div className="flex rounded-lg bg-slate-800 p-0.5">
                <button
                  type="button"
                  onClick={() => setViewport("desktop")}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                    viewport === "desktop"
                      ? "bg-slate-700 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  <Monitor className="h-3.5 w-3.5" />
                  <span>Desktop</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewport("mobile")}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                    viewport === "mobile"
                      ? "bg-slate-700 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  <span>Mobile</span>
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  applyPreviewPath(pathDraft);
                }}
                className="flex min-w-0 flex-1 items-center gap-1.5"
              >
                <input
                  type="text"
                  value={pathDraft}
                  onChange={(e) => setPathDraft(e.target.value)}
                  className="h-8 min-w-0 flex-1 rounded-lg border border-white/10 bg-slate-950 px-2.5 font-mono text-xs text-slate-200 outline-none focus:border-emerald-400/60"
                  aria-label="Caminho de pré-visualização"
                />
                <button
                  type="submit"
                  className="h-8 shrink-0 rounded-lg bg-slate-800 px-3 text-xs font-semibold text-white hover:bg-slate-700"
                >
                  Ir
                </button>
              </form>
            </div>

            <div className="flex justify-center rounded-2xl border border-white/10 bg-slate-900/60 p-2">
              <div
                className={`overflow-hidden rounded-xl border border-white/10 bg-slate-950 shadow-xl transition-all ${
                  viewport === "mobile"
                    ? "h-[760px] w-full max-w-[390px]"
                    : "h-[72dvh] min-h-[520px] w-full"
                }`}
              >
                <iframe
                  key={iframeSrc}
                  src={iframeSrc}
                  title="Pré-visualização Build de Testes"
                  className="h-full w-full bg-slate-950"
                  allow="geolocation"
                />
              </div>
            </div>

            <p className="text-center text-[11px] text-slate-400">
              Se o teu navegador (ex.: Safari / iOS) bloquear cookies dentro do
              iframe, usa o botão{" "}
              <a
                href={fullOpenHref}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-emerald-400 hover:underline"
              >
                Abrir Build de Testes (Ecrã Inteiro)
              </a>{" "}
              acima.
            </p>
          </section>
        )}

        {/* Tab 2: Pending Changes */}
        {activeTab === "changes" && (
          <section className="flex flex-col gap-3 pb-6">
            {loadingStatus && !status ? (
              <div className="flex items-center justify-center gap-2 rounded-2xl border border-white/10 bg-slate-900 py-12 text-xs text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                <span>A carregar alterações do GitHub…</span>
              </div>
            ) : !status ? (
              <div className="rounded-2xl border border-white/10 bg-slate-900 p-6 text-center text-xs text-slate-400">
                Sem dados disponíveis.
              </div>
            ) : status.aheadBy === 0 ? (
              <div className="rounded-2xl border border-emerald-500/20 bg-emerald-950/20 p-6 text-center text-xs text-emerald-200">
                Não há alterações pendentes: <code className="font-mono">staging</code>{" "}
                está alinhado com <code className="font-mono">main</code>.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-white/10 bg-slate-900 p-3.5">
                    <div className="text-[11px] text-slate-400">
                      Commits pendentes
                    </div>
                    <div className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
                      {status.aheadBy}
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-slate-900 p-3.5">
                    <div className="text-[11px] text-slate-400">
                      Ficheiros alterados
                    </div>
                    <div className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
                      {status.totalFiles}
                    </div>
                  </div>
                  <div className="col-span-2 rounded-xl border border-white/10 bg-slate-900 p-3.5 sm:col-span-1">
                    <div className="text-[11px] text-slate-400">
                      Deploy staging
                    </div>
                    <div className="mt-1 truncate text-sm font-bold text-emerald-300">
                      {deployBadge.label}
                    </div>
                  </div>
                </div>

                {/* Commits */}
                <div className="overflow-hidden rounded-2xl border border-white/10 bg-slate-900">
                  <div className="border-b border-white/10 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-400">
                    Commits em espera
                  </div>
                  <div className="divide-y divide-white/5">
                    {status.commits.map((c) => (
                      <div
                        key={c.sha}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
                      >
                        <div className="flex min-w-0 items-start gap-2.5">
                          <GitCommitHorizontal className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-100">
                              {c.message}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-400">
                              {c.author} · {formatDatePt(c.date)}
                            </div>
                          </div>
                        </div>
                        <a
                          href={c.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 rounded-md bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-sky-300 hover:bg-slate-700"
                        >
                          {c.sha}
                        </a>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Files */}
                <div className="overflow-hidden rounded-2xl border border-white/10 bg-slate-900">
                  <button
                    type="button"
                    onClick={() => setShowFiles((prev) => !prev)}
                    className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-bold uppercase tracking-wider text-slate-400 hover:bg-white/5"
                  >
                    <span>Ficheiros modificados ({status.totalFiles})</span>
                    {showFiles ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </button>
                  {showFiles && (
                    <div className="max-h-96 divide-y divide-white/5 overflow-y-auto border-t border-white/10">
                      {status.files.map((f) => (
                        <div
                          key={f.filename}
                          className="flex items-center justify-between gap-2 px-4 py-2 text-[11.5px]"
                        >
                          <span className="truncate font-mono text-slate-200">
                            {f.filename}
                          </span>
                          <div className="flex shrink-0 items-center gap-2 font-mono tabular-nums">
                            <span className="text-emerald-400">
                              +{f.additions}
                            </span>
                            <span className="text-rose-400">-{f.deletions}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
