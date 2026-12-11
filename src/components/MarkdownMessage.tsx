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

export const MarkdownMessage: React.FC<{ content: string }> = ({ content }) => {
  return (
    <div className="michi-markdown text-[13.5px] leading-relaxed break-words">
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
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};
