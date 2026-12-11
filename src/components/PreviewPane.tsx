import React, { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Globe,
  FileCode2,
  ArrowLeft,
  ArrowRight,
  RefreshCw,
  ExternalLink,
  X,
  Code2,
  Eye,
  Copy,
  Check,
  ZoomIn,
  ZoomOut,
  FileText,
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
  onChangeTarget: (next: PreviewTarget) => void;
  onClose: () => void;
}

export const PreviewPane: React.FC<PreviewPaneProps> = ({
  bot,
  target,
  onChangeTarget,
  onClose,
}) => {
  const [width, setWidth] = useState(480);
  const [urlInput, setUrlInput] = useState("http://localhost:5173");
  const [urlHistory, setUrlHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [filePreview, setFilePreview] = useState<WorkspaceFilePreview | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [showRawSource, setShowRawSource] = useState(false);
  const [imageZoom100, setImageZoom100] = useState(false);
  const [copiedSource, setCopiedSource] = useState(false);
  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceFileEntry[]>([]);

  const dragRef = useRef<{ startX: number; startW: number } | null>(null);

  const mode = target?.mode || "browser";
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
    }
  }, [target, loadFilePreview]);

  // Auto-reload workspace file previews when the bot edits files
  useEffect(() => {
    let unsub: (() => void) | undefined;
    listen<{ botId: string }>("bot:files_updated", (e) => {
      if (e.payload.botId !== bot.id) return;
      loadWorkspaceList();
      if (target?.mode === "file" && target.relativePath) {
        loadFilePreview(target.relativePath);
      }
    }).then((u) => {
      unsub = u;
    });
    return () => {
      if (unsub) unsub();
    };
  }, [bot.id, target, loadWorkspaceList, loadFilePreview]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragRef.current) return;
      const delta = dragRef.current.startX - e.clientX;
      setWidth(Math.min(820, Math.max(340, dragRef.current.startW + delta)));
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

  const navigateUrl = (raw: string) => {
    let clean = raw.trim();
    if (!clean) return;
    if (
      !clean.startsWith("http://") &&
      !clean.startsWith("https://") &&
      clean.includes(".")
    ) {
      clean = `https://${clean}`;
    } else if (clean.startsWith("localhost")) {
      clean = `http://${clean}`;
    }
    if (clean.startsWith("http://") || clean.startsWith("https://")) {
      const nextHist = [...urlHistory.slice(0, historyIdx + 1), clean];
      setUrlHistory(nextHist);
      setHistoryIdx(nextHist.length - 1);
      setUrlInput(clean);
      onChangeTarget({ mode: "url", url: clean });
    } else {
      onChangeTarget({ mode: "file", relativePath: clean });
    }
  };

  const handleSubmitAddress = (e: React.FormEvent) => {
    e.preventDefault();
    navigateUrl(urlInput);
  };

  const handleBack = () => {
    if (historyIdx > 0) {
      const idx = historyIdx - 1;
      setHistoryIdx(idx);
      const u = urlHistory[idx];
      setUrlInput(u);
      onChangeTarget({ mode: "url", url: u });
    }
  };

  const handleForward = () => {
    if (historyIdx < urlHistory.length - 1) {
      const idx = historyIdx + 1;
      setHistoryIdx(idx);
      const u = urlHistory[idx];
      setUrlInput(u);
      onChangeTarget({ mode: "url", url: u });
    }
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
      {/* Drag-to-resize Left Edge Handle */}
      <div
        onMouseDown={(e) => {
          dragRef.current = { startX: e.clientX, startW: width };
        }}
        title="Drag to resize preview sidebar"
        className="absolute bottom-0 left-0 top-0 z-20 w-1.5 cursor-col-resize transition-colors hover:bg-[var(--border-strong)]"
      />

      {/* Top Mode & Window Bar */}
      <div
        className="flex h-[54px] shrink-0 items-center justify-between border-b px-3"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div
          className="grid grid-cols-2 gap-1 rounded-lg border p-0.5 text-[11px] font-medium"
          style={{
            backgroundColor: "var(--bg-app)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <button
            onClick={() =>
              onChangeTarget({
                mode: "url",
                url: currentUrl || (urlInput.startsWith("http") ? urlInput : "http://localhost:5173"),
              })
            }
            className="flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors"
            style={{
              backgroundColor: mode !== "file" ? "var(--bg-elevated)" : "transparent",
              color: mode !== "file" ? "var(--text-primary)" : "var(--text-muted)",
            }}
          >
            <Globe className="h-3 w-3" />
            <span>Browser</span>
          </button>
          <button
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
            <span>File Preview</span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          {currentUrl && (
            <button
              onClick={() => api.openExternalUrl(currentUrl)}
              title="Open in default Windows browser"
              className="btn-ghost flex h-7 items-center gap-1 rounded-lg px-2 text-[11px]"
            >
              <ExternalLink className="h-3 w-3" />
              <span className="hidden sm:inline">External</span>
            </button>
          )}
          <button
            onClick={onClose}
            title="Close Preview"
            className="btn-ghost flex h-7 w-7 items-center justify-center rounded-lg"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Browser Address / Navigation Chrome */}
      <form
        onSubmit={handleSubmitAddress}
        className="flex items-center gap-1.5 border-b px-2.5 py-2"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <button
          type="button"
          onClick={handleBack}
          disabled={mode === "file" || historyIdx <= 0}
          className="btn-ghost flex h-7 w-7 shrink-0 items-center justify-center rounded-lg disabled:opacity-30"
          title="Back"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleForward}
          disabled={mode === "file" || historyIdx >= urlHistory.length - 1}
          className="btn-ghost flex h-7 w-7 shrink-0 items-center justify-center rounded-lg disabled:opacity-30"
          title="Forward"
        >
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            if (mode === "file" && currentFilePath) {
              loadFilePreview(currentFilePath);
            } else {
              setReloadNonce((n) => n + 1);
            }
          }}
          className="btn-ghost flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
          title="Reload"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loadingFile ? "animate-spin" : ""}`} />
        </button>

        <input
          type="text"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="http://localhost:5173 or workspace file path..."
          className="min-w-0 flex-1 rounded-lg border px-2.5 py-1 font-mono text-[11px] outline-none focus:border-[var(--border-strong)]"
          style={{
            backgroundColor: "var(--bg-app)",
            borderColor: "var(--border-subtle)",
            color: "var(--text-primary)",
          }}
        />
      </form>

      {/* Main Content Area */}
      {mode !== "file" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {currentUrl ? (
            <>
              <iframe
                key={`${currentUrl}-${reloadNonce}`}
                src={currentUrl}
                title="Built-in Preview Browser"
                className="min-h-0 w-full flex-1 border-0 bg-white"
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"
              />
              <div
                className="flex items-center justify-between border-t px-3 py-1.5 text-[10.5px]"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                <span className="truncate">Site blank due to X-Frame-Options?</span>
                <button
                  type="button"
                  onClick={() => api.openExternalUrl(currentUrl)}
                  className="btn-secondary shrink-0 rounded-md px-2 py-0.5 text-[10.5px]"
                >
                  Open in System Browser
                </button>
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
              <Globe className="h-9 w-9 opacity-45" style={{ color: "var(--text-secondary)" }} />
              <div className="mt-3 text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                Built-in Preview Browser
              </div>
              <p className="mt-1 max-w-xs text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
                Preview local web apps, localhost dev servers, or HTML reports directly beside your chat.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                {["http://localhost:5173", "http://localhost:3000", "http://localhost:8000"].map(
                  (preset) => (
                    <button
                      key={preset}
                      onClick={() => navigateUrl(preset)}
                      className="btn-secondary rounded-lg px-2.5 py-1 font-mono text-[11px]"
                    >
                      {preset.replace("http://", "")}
                    </button>
                  )
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Quick workspace file strip + Source/Preview toolbar */}
          <div
            className="flex items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px]"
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
                className="min-w-0 max-w-[230px] rounded-md border px-2 py-1 font-mono text-[11px] outline-none"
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
                {currentFilePath || "No workspace files yet"}
              </span>
            )}

            <div className="flex items-center gap-1">
              {(isHtml || isMarkdown) && filePreview && (
                <button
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
                  onClick={() => setImageZoom100((v) => !v)}
                  className="btn-secondary flex items-center gap-1 rounded-md px-2 py-1 text-[10.5px]"
                >
                  {imageZoom100 ? <ZoomOut className="h-3 w-3" /> : <ZoomIn className="h-3 w-3" />}
                  <span>{imageZoom100 ? "Fit" : "100%"}</span>
                </button>
              )}
              {filePreview?.textContent && (
                <button
                  onClick={handleCopySource}
                  className="btn-ghost flex items-center gap-1 rounded-md px-1.5 py-1 text-[10.5px]"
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
              <div className="flex h-full flex-col items-center justify-center p-6 text-center text-xs" style={{ color: "var(--text-muted)" }}>
                <FileText className="mb-2 h-7 w-7 opacity-45" />
                Click any file artifact chip or link in chat to preview HTML pages, images, Markdown, PDFs, or code right here.
              </div>
            ) : isHtml && !showRawSource && filePreview.textContent ? (
              <iframe
                key={`${filePreview.relativePath}-${reloadNonce}`}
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
              <div className="flex min-h-full items-center justify-center p-4" style={{ backgroundColor: "var(--bg-app)" }}>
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
              <div className="min-h-full font-mono text-[11.5px]" style={{ backgroundColor: "var(--code-bg)" }}>
                {(filePreview.textContent || "").split("\n").map((line, idx) => (
                  <div
                    key={idx}
                    className="flex border-b border-transparent px-3 py-0.5 hover:bg-white/[0.03]"
                  >
                    <span
                      className="w-10 shrink-0 select-none pr-3 text-right opacity-45"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {idx + 1}
                    </span>
                    <span className="whitespace-pre-wrap break-all" style={{ color: "var(--text-primary)" }}>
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
