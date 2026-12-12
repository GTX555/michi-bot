import React, { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Globe,
  FileCode2,
  ArrowLeft,
  ArrowRight,
  RotateCw,
  ExternalLink,
  X,
  Code2,
  Eye,
  Copy,
  Check,
  ZoomIn,
  ZoomOut,
  FileText,
  Lock,
  Search,
  ArrowUpRight,
} from "lucide-react";
import type {
  Bot,
  PreviewTarget,
  WorkspaceFileEntry,
  WorkspaceFilePreview,
} from "../types";
import { api } from "../lib/api";
import { MarkdownMessage } from "./MarkdownMessage";

interface PreviewPaneProps {
  bot: Bot;
  target: PreviewTarget | null;
  hiddenByOverlay?: boolean;
  onChangeTarget: (next: PreviewTarget) => void;
  onClose: () => void;
}

const BOOKMARKS: { label: string; sub: string; url: string }[] = [
  { label: "Google", sub: "google.com", url: "https://www.google.com" },
  { label: "GitHub", sub: "github.com", url: "https://github.com" },
  { label: "YouTube", sub: "youtube.com", url: "https://www.youtube.com" },
  { label: "Wikipedia", sub: "wikipedia.org", url: "https://en.wikipedia.org" },
  { label: "Vite Dev", sub: "localhost:5173", url: "http://localhost:5173" },
  { label: "Next / React", sub: "localhost:3000", url: "http://localhost:3000" },
  { label: "API Server", sub: "localhost:8000", url: "http://localhost:8000" },
];

export const PreviewPane: React.FC<PreviewPaneProps> = ({
  bot,
  target,
  hiddenByOverlay = false,
  onChangeTarget,
  onClose,
}) => {
  const [width, setWidth] = useState(500);
  const [urlInput, setUrlInput] = useState("");
  const [pageTitle, setPageTitle] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [browserError, setBrowserError] = useState<string | null>(null);
  const [navNonce, setNavNonce] = useState(0);

  const [filePreview, setFilePreview] = useState<WorkspaceFilePreview | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [showRawSource, setShowRawSource] = useState(false);
  const [imageZoom100, setImageZoom100] = useState(false);
  const [copiedSource, setCopiedSource] = useState(false);
  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceFileEntry[]>([]);

  const viewportRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startX: number; startW: number } | null>(null);
  const loadedUrlRef = useRef<string | null>(null);
  const loadedNonceRef = useRef<number>(-1);
  const rafRef = useRef<number | null>(null);

  const mode = target?.mode === "file" ? "file" : "url";
  const currentUrl = target?.mode === "url" ? target.url : "";
  const currentFilePath = target?.mode === "file" ? target.relativePath : "";

  const loadWorkspaceList = useCallback(async () => {
    try {
      const entries = await api.listWorkspaceFiles(bot.id, ".");
      setWorkspaceFiles(entries.filter((e) => !e.isDir));
    } catch {
      setWorkspaceFiles([]);
    }
  }, [bot.id]);

  const loadFilePreview = useCallback(
    async (relPath: string) => {
      if (!relPath) return;
      setLoadingFile(true);
      setFileError(null);
      try {
        const res = await api.readWorkspaceFilePreview(bot.id, relPath);
        setFilePreview(res);
      } catch (err) {
        setFilePreview(null);
        setFileError(String(err));
      } finally {
        setLoadingFile(false);
      }
    },
    [bot.id]
  );

  useEffect(() => {
    loadWorkspaceList();
  }, [loadWorkspaceList]);

  useEffect(() => {
    if (target?.mode === "url") {
      setUrlInput(target.url);
    } else if (target?.mode === "file") {
      setUrlInput(target.relativePath);
      setShowRawSource(false);
      loadFilePreview(target.relativePath);
    } else {
      setUrlInput("");
    }
  }, [target, loadFilePreview]);

  // Listen to native WebView2 events from browser.rs
  useEffect(() => {
    const unsubs: (() => void)[] = [];
    listen<{ url: string }>("preview:navigated", (e) => {
      if (e.payload.url && mode === "url") {
        loadedUrlRef.current = e.payload.url;
        setUrlInput(e.payload.url);
      }
    }).then((u) => unsubs.push(u));

    listen<{ title: string }>("preview:title", (e) => {
      setPageTitle(e.payload.title || "");
    }).then((u) => unsubs.push(u));

    listen<{ loading: boolean; url?: string }>("preview:loading", (e) => {
      setIsLoading(Boolean(e.payload.loading));
    }).then((u) => unsubs.push(u));

    listen<{ botId: string }>("bot:files_updated", (e) => {
      if (e.payload.botId !== bot.id) return;
      loadWorkspaceList();
      if (target?.mode === "file" && target.relativePath) {
        loadFilePreview(target.relativePath);
      }
    }).then((u) => unsubs.push(u));

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [bot.id, mode, target, loadWorkspaceList, loadFilePreview]);

  // Hide native child WebView2 whenever this panel closes or switches away
  useEffect(() => {
    return () => {
      api.previewBrowserHide().catch(() => {});
    };
  }, []);

  const measureAndSyncBounds = useCallback(() => {
    if (!viewportRef.current) return;
    const rect = viewportRef.current.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 40) return;
    api
      .previewBrowserSetBounds({
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      })
      .catch(() => {});
  }, []);

  // Synchronize embedded WebView2 visibility, URL, and screen coordinates
  useEffect(() => {
    const shouldShowWebview =
      mode === "url" && Boolean(currentUrl.trim()) && !hiddenByOverlay;

    if (!shouldShowWebview) {
      api.previewBrowserHide().catch(() => {});
      return;
    }

    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect || rect.width < 40 || rect.height < 40) {
      const id = requestAnimationFrame(() => measureAndSyncBounds());
      return () => cancelAnimationFrame(id);
    }

    const needsNavigate =
      loadedUrlRef.current !== currentUrl || loadedNonceRef.current !== navNonce;

    if (needsNavigate) {
      setBrowserError(null);
      setIsLoading(true);
      loadedUrlRef.current = currentUrl;
      loadedNonceRef.current = navNonce;
      api
        .previewBrowserNavigate({
          url: currentUrl,
          x: Math.round(rect.left),
          y: Math.round(rect.top),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        })
        .then((normalized) => {
          loadedUrlRef.current = normalized;
          setUrlInput(normalized);
        })
        .catch((err) => {
          setIsLoading(false);
          setBrowserError(String(err));
        });
    } else {
      api.previewBrowserShow().catch(() => {});
      measureAndSyncBounds();
    }
  }, [mode, currentUrl, hiddenByOverlay, navNonce, measureAndSyncBounds]);

  // Keep native child WebView2 bounds locked to viewportRef during drag-resize or window resize
  useEffect(() => {
    if (mode !== "url" || !currentUrl || hiddenByOverlay || !viewportRef.current) {
      return;
    }
    const scheduleSync = () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        measureAndSyncBounds();
      });
    };
    const ro = new ResizeObserver(scheduleSync);
    ro.observe(viewportRef.current);
    window.addEventListener("resize", scheduleSync);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", scheduleSync);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [mode, currentUrl, hiddenByOverlay, measureAndSyncBounds]);

  // Drag resize panel
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragRef.current) return;
      const delta = dragRef.current.startX - e.clientX;
      setWidth(Math.min(900, Math.max(360, dragRef.current.startW + delta)));
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, []);

  const navigateInput = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    if (
      mode === "file" &&
      !clean.startsWith("http://") &&
      !clean.startsWith("https://") &&
      !clean.startsWith("localhost") &&
      workspaceFiles.some((f) => f.relativePath === clean || f.name === clean)
    ) {
      onChangeTarget({ mode: "file", relativePath: clean });
      return;
    }
    setNavNonce((n) => n + 1);
    onChangeTarget({ mode: "url", url: clean });
  };

  const handleSubmitAddress = (e: React.FormEvent) => {
    e.preventDefault();
    navigateInput(urlInput);
  };

  const handleCopySource = async () => {
    if (!filePreview?.textContent) return;
    try {
      await navigator.clipboard.writeText(filePreview.textContent);
      setCopiedSource(true);
      setTimeout(() => setCopiedSource(false), 1400);
    } catch {
      // ignore
    }
  };

  const mime = filePreview?.mimeType || "";
  const isHtml = mime === "text/html";
  const isMarkdown = mime === "text/markdown";
  const isPdf = mime === "application/pdf";
  const isImage = mime.startsWith("image/");

  return (
    <aside
      className="animate-slide-right relative flex h-full shrink-0 flex-col border-l"
      style={{
        width,
        backgroundColor: "var(--bg-sidebar)",
        borderColor: "var(--border-subtle)",
      }}
    >
      {/* Drag-to-resize Left Edge */}
      <div
        onMouseDown={(e) => {
          dragRef.current = { startX: e.clientX, startW: width };
        }}
        title="Drag to resize preview pane"
        className="absolute bottom-0 left-0 top-0 z-20 w-1 cursor-col-resize transition-colors hover:bg-[var(--border-strong)]"
      />

      {/* 48px Top Header */}
      <div
        className="flex h-[48px] shrink-0 items-center justify-between gap-2 border-b px-3"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            className="grid shrink-0 grid-cols-2 rounded-lg border p-0.5 text-[11px] font-medium"
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <button
              type="button"
              onClick={() =>
                onChangeTarget({
                  mode: "url",
                  url: currentUrl || (urlInput.startsWith("http") ? urlInput : ""),
                })
              }
              className="flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors"
              style={{
                backgroundColor: mode === "url" ? "var(--bg-elevated)" : "transparent",
                color: mode === "url" ? "var(--text-primary)" : "var(--text-muted)",
              }}
            >
              <Globe className="h-3 w-3" />
              <span>Browser</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const fallback = currentFilePath || workspaceFiles[0]?.relativePath || "";
                onChangeTarget({ mode: "file", relativePath: fallback });
              }}
              className="flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors"
              style={{
                backgroundColor: mode === "file" ? "var(--bg-elevated)" : "transparent",
                color: mode === "file" ? "var(--text-primary)" : "var(--text-muted)",
              }}
            >
              <FileCode2 className="h-3 w-3" />
              <span>Files</span>
            </button>
          </div>

          <span className="truncate text-[11.5px]" style={{ color: "var(--text-secondary)" }}>
            {mode === "url"
              ? pageTitle || (currentUrl ? "Web Preview" : "New Tab")
              : filePreview?.name || "Workspace Preview"}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {mode === "url" && currentUrl && (
            <button
              type="button"
              onClick={() => api.openExternalUrl(loadedUrlRef.current || currentUrl)}
              title="Open in external Windows browser"
              className="btn-ghost flex h-7 w-7 items-center justify-center rounded-md"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              api.previewBrowserHide().catch(() => {});
              onClose();
            }}
            title="Close Preview"
            className="btn-ghost flex h-7 w-7 items-center justify-center rounded-md"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 40px Address / Navigation Chrome */}
      <form
        onSubmit={handleSubmitAddress}
        className="relative flex h-[40px] shrink-0 items-center gap-1 border-b px-2.5"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <button
          type="button"
          onClick={() => api.previewBrowserBack().catch(() => {})}
          disabled={mode === "file" || !currentUrl}
          className="btn-ghost flex h-7 w-7 shrink-0 items-center justify-center rounded-md disabled:opacity-30"
          title="Back"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => api.previewBrowserForward().catch(() => {})}
          disabled={mode === "file" || !currentUrl}
          className="btn-ghost flex h-7 w-7 shrink-0 items-center justify-center rounded-md disabled:opacity-30"
          title="Forward"
        >
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            if (mode === "file" && currentFilePath) {
              loadFilePreview(currentFilePath);
            } else if (currentUrl) {
              setIsLoading(true);
              api.previewBrowserReload().catch(() => {});
            }
          }}
          disabled={mode === "url" && !currentUrl}
          className="btn-ghost flex h-7 w-7 shrink-0 items-center justify-center rounded-md disabled:opacity-30"
          title="Reload"
        >
          <RotateCw
            className={`h-3.5 w-3.5 ${(isLoading || loadingFile) ? "animate-spin" : ""}`}
          />
        </button>

        <div
          className="flex h-7 min-w-0 flex-1 items-center gap-2 rounded-lg border px-2.5 transition-colors focus-within:border-[var(--border-strong)]"
          style={{
            backgroundColor: "var(--bg-app)",
            borderColor: "var(--border-subtle)",
          }}
        >
          {mode === "url" ? (
            currentUrl.startsWith("https://") ? (
              <Lock className="h-3 w-3 shrink-0" style={{ color: "var(--text-muted)" }} />
            ) : (
              <Search className="h-3 w-3 shrink-0" style={{ color: "var(--text-muted)" }} />
            )
          ) : (
            <FileText className="h-3 w-3 shrink-0" style={{ color: "var(--text-muted)" }} />
          )}
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="Enter URL, localhost port, or search Google..."
            className="w-full bg-transparent font-mono text-[11px] outline-none placeholder:text-[var(--text-muted)]"
            style={{ color: "var(--text-primary)" }}
          />
        </div>

        {isLoading && mode === "url" && (
          <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-[2px] overflow-hidden">
            <div
              className="michi-loading-bar h-full w-1/3"
              style={{ backgroundColor: "var(--signal)" }}
            />
          </div>
        )}
      </form>

      {/* Main Content Viewport */}
      {mode === "url" ? (
        <div ref={viewportRef} className="relative flex min-h-0 flex-1 flex-col" style={{ backgroundColor: "var(--bg-app)" }}>
          {browserError ? (
            <div className="m-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-300">
              <div className="font-semibold">Browser Navigation Error</div>
              <div className="mt-1 opacity-90">{browserError}</div>
            </div>
          ) : currentUrl ? (
            <div className="flex flex-1 items-center justify-center text-xs" style={{ color: "var(--text-muted)" }}>
              {hiddenByOverlay ? (
                <span>Preview paused while dialog is open</span>
              ) : (
                <span>Loading embedded WebView2 session...</span>
              )}
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-6">
              <div className="w-full max-w-sm space-y-5">
                <div className="text-center">
                  <div
                    className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border"
                    style={{
                      backgroundColor: "var(--bg-surface)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    <Globe className="h-4.5 w-4.5" />
                  </div>
                  <h3 className="mt-3 text-sm font-semibold tracking-tight" style={{ color: "var(--text-primary)" }}>
                    Embedded Browser
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
                    Powered natively by Edge WebView2. Open any website, docs, or local app server beside your conversation.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {BOOKMARKS.map((bm) => (
                    <button
                      key={bm.url}
                      type="button"
                      onClick={() => navigateInput(bm.url)}
                      className="card-interactive flex items-center justify-between rounded-xl border px-3 py-2 text-left"
                      style={{
                        backgroundColor: "var(--bg-surface)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium" style={{ color: "var(--text-primary)" }}>
                          {bm.label}
                        </div>
                        <div className="truncate font-mono text-[10px]" style={{ color: "var(--text-muted)" }}>
                          {bm.sub}
                        </div>
                      </div>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--text-muted)" }} />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* File Switcher + Source/Preview Controls */}
          <div
            className="flex h-[36px] shrink-0 items-center justify-between gap-2 border-b px-3 text-[11px]"
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-subtle)",
            }}
          >
            {workspaceFiles.length > 0 ? (
              <select
                value={currentFilePath}
                onChange={(e) =>
                  onChangeTarget({ mode: "file", relativePath: e.target.value })
                }
                className="min-w-0 max-w-[240px] rounded-md border px-2 py-1 font-mono text-[11px] outline-none"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              >
                {!currentFilePath && <option value="">Select workspace file...</option>}
                {workspaceFiles.map((f) => (
                  <option key={f.relativePath} value={f.relativePath}>
                    {f.relativePath}
                  </option>
                ))}
              </select>
            ) : (
              <span className="truncate font-mono" style={{ color: "var(--text-muted)" }}>
                {currentFilePath || "No workspace files"}
              </span>
            )}

            <div className="flex items-center gap-1">
              {(isHtml || isMarkdown) && filePreview && (
                <button
                  type="button"
                  onClick={() => setShowRawSource((v) => !v)}
                  className="btn-secondary flex items-center gap-1 rounded-md px-2 py-1 text-[10.5px]"
                >
                  {showRawSource ? (
                    <>
                      <Eye className="h-3 w-3" />
                      <span>Preview</span>
                    </>
                  ) : (
                    <>
                      <Code2 className="h-3 w-3" />
                      <span>Source</span>
                    </>
                  )}
                </button>
              )}
              {isImage && filePreview && (
                <button
                  type="button"
                  onClick={() => setImageZoom100((v) => !v)}
                  className="btn-secondary flex items-center gap-1 rounded-md px-2 py-1 text-[10.5px]"
                >
                  {imageZoom100 ? <ZoomOut className="h-3 w-3" /> : <ZoomIn className="h-3 w-3" />}
                  <span>{imageZoom100 ? "Fit" : "100%"}</span>
                </button>
              )}
              {filePreview?.textContent && (
                <button
                  type="button"
                  onClick={handleCopySource}
                  className="btn-ghost flex items-center gap-1 rounded-md px-1.5 py-1 text-[10.5px]"
                  title="Copy file contents"
                >
                  {copiedSource ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                </button>
              )}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-auto">
            {fileError ? (
              <div className="m-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
                {fileError}
              </div>
            ) : !filePreview ? (
              <div
                className="flex h-full flex-col items-center justify-center p-6 text-center text-xs"
                style={{ color: "var(--text-muted)" }}
              >
                <FileText className="mb-2 h-7 w-7 opacity-40" />
                <p className="max-w-xs leading-relaxed">
                  Click any generated file chip or link in chat to preview HTML pages, images, Markdown, PDFs, or source code here.
                </p>
              </div>
            ) : isHtml && !showRawSource && filePreview.textContent ? (
              <iframe
                srcDoc={filePreview.textContent}
                title={filePreview.name}
                className="h-full w-full border-0 bg-white"
                sandbox="allow-scripts allow-forms allow-modals"
              />
            ) : isPdf && filePreview.dataUrl ? (
              <iframe
                src={filePreview.dataUrl}
                title={filePreview.name}
                className="h-full w-full border-0"
              />
            ) : isImage && filePreview.dataUrl && !showRawSource ? (
              <div
                className="flex min-h-full items-center justify-center p-4"
                style={{ backgroundColor: "var(--bg-app)" }}
              >
                <img
                  src={filePreview.dataUrl}
                  alt={filePreview.name}
                  className={
                    imageZoom100
                      ? "max-w-none rounded-lg border"
                      : "max-h-full max-w-full rounded-lg border object-contain"
                  }
                  style={{ borderColor: "var(--border-subtle)" }}
                />
              </div>
            ) : isMarkdown && !showRawSource && filePreview.textContent ? (
              <div className="p-5" style={{ backgroundColor: "var(--bg-app)" }}>
                <MarkdownMessage
                  content={filePreview.textContent}
                  onOpenUrl={(u) => onChangeTarget({ mode: "url", url: u })}
                  onOpenFile={(rel) => onChangeTarget({ mode: "file", relativePath: rel })}
                />
              </div>
            ) : (
              <div
                className="min-h-full font-mono text-[11.5px]"
                style={{ backgroundColor: "var(--code-bg)" }}
              >
                {(filePreview.textContent || "").split("\n").map((line, idx) => (
                  <div
                    key={idx}
                    className="flex border-b border-transparent px-3 py-0.5 hover:bg-white/[0.03]"
                  >
                    <span
                      className="tabular-nums w-10 shrink-0 select-none pr-3 text-right opacity-45"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {idx + 1}
                    </span>
                    <span
                      className="whitespace-pre-wrap break-all"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {line}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
