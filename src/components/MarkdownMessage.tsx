import React, { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy } from "lucide-react";

const CodeBlock: React.FC<{
  language?: string;
  children: React.ReactNode;
}> = ({ language, children }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const raw =
      typeof children === "string"
        ? children
        : Array.isArray(children)
        ? children.join("")
        : String(children ?? "");
    try {
      await navigator.clipboard.writeText(raw.replace(/\n$/, ""));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="my-2.5 overflow-hidden rounded-xl border"
      style={{
        backgroundColor: "var(--code-bg)",
        borderColor: "var(--border-subtle)",
      }}
    >
      <div
        className="flex items-center justify-between border-b px-3 py-1.5 text-[10.5px]"
        style={{
          borderColor: "var(--border-subtle)",
          color: "var(--text-muted)",
        }}
      >
        <span className="font-mono uppercase">{language || "code"}</span>
        <button
          onClick={handleCopy}
          className="btn-ghost flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px]"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre className="m-0 border-0 bg-transparent p-3 overflow-x-auto text-[12px] leading-relaxed">
        <code>{children}</code>
      </pre>
    </div>
  );
};

export const MarkdownMessage: React.FC<{
  content: string;
  compact?: boolean;
  knownFiles?: string[];
  onOpenUrl?: (url: string) => void;
  onOpenFile?: (relativePath: string) => void;
}> = ({ content, compact = false, knownFiles, onOpenUrl, onOpenFile }) => {
  const knownSet = React.useMemo(() => {
    const s = new Set<string>();
    for (const f of knownFiles || []) {
      s.add(f.replace(/\\/g, "/"));
    }
    return s;
  }, [knownFiles]);

  return (
    <div
      className={`michi-markdown ${
        compact ? "michi-markdown-compact text-[13.5px]" : "text-[13.5px] leading-relaxed"
      } break-words`}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre({ children }) {
            const child = React.Children.toArray(children)[0];
            if (React.isValidElement<{ className?: string; children?: React.ReactNode }>(child)) {
              const cls = child.props.className || "";
              const match = /language-([a-zA-Z0-9_-]+)/.exec(cls);
              return (
                <CodeBlock language={match?.[1]}>
                  {child.props.children}
                </CodeBlock>
              );
            }
            return <pre>{children}</pre>;
          },
          a({ href, children, ...props }) {
            const target = href || "";
            const isWeb = target.startsWith("http://") || target.startsWith("https://");
            if (isWeb && onOpenUrl) {
              return (
                <a
                  {...props}
                  href={target}
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenUrl(target);
                  }}
                >
                  {children}
                </a>
              );
            }
            if (target && !isWeb && !target.startsWith("#") && !target.startsWith("mailto:") && onOpenFile) {
              return (
                <a
                  {...props}
                  href={target}
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenFile(target.replace(/^\.\//, ""));
                  }}
                >
                  {children}
                </a>
              );
            }
            return (
              <a {...props} href={target} target="_blank" rel="noreferrer">
                {children}
              </a>
            );
          },
          code({ className, children, ...props }) {
            const text =
              typeof children === "string"
                ? children.trim()
                : Array.isArray(children)
                ? children.join("").trim()
                : "";
            const isBlock = Boolean(className && className.includes("language-"));
            if (!isBlock && text && onOpenFile && knownSet.has(text.replace(/^\.\//, "").replace(/\\/g, "/"))) {
              const clean = text.replace(/^\.\//, "").replace(/\\/g, "/");
              return (
                <button
                  type="button"
                  onClick={() => onOpenFile(clean)}
                  title={`Open ${clean} in right sidebar Preview`}
                  className="mx-0.5 inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[0.82em] underline decoration-dotted hover:border-[var(--border-strong)]"
                  style={{
                    backgroundColor: "var(--code-bg)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-primary)",
                  }}
                >
                  {children}
                </button>
              );
            }
            return (
              <code className={className} {...props}>
                {children}
              </code>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};
