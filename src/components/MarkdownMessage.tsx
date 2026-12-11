import React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export const MarkdownMessage: React.FC<{ content: string }> = ({ content }) => {
  return (
    <div className="michi-markdown text-[13.5px] leading-relaxed break-words">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
    </div>
  );
};
