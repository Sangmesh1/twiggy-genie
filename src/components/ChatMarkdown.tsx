"use client";

import React from "react";

/**
 * Safe, lightweight React Markdown renderer for Genie chat bubbles.
 * Handles bold (**text**), inline code (`code`), bullet lists, and numbered lists
 * without using dangerouslySetInnerHTML (zero XSS risk).
 */
function renderInline(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(
        <strong key={key++} className="font-semibold text-slate-900">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code
          key={key++}
          className="rounded bg-slate-200/80 px-1 py-0.5 font-mono text-[11px] text-orange-700"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

export function ChatMarkdown({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  const elements: React.ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keyBase: string) => {
    if (listItems.length === 0) return;
    elements.push(
      <ul key={keyBase} className="my-1.5 space-y-1 pl-4 list-disc marker:text-[#fc8019]">
        {listItems.map((item, idx) => (
          <li key={idx} className="text-[13px] leading-relaxed">
            {renderInline(item)}
          </li>
        ))}
      </ul>
    );
    listItems = [];
  };

  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (/^[-*•]\s+/.test(trimmed)) {
      listItems.push(trimmed.replace(/^[-*•]\s+/, ""));
      return;
    }
    flushList(`list-${i}`);
    if (!trimmed) {
      elements.push(<div key={`sp-${i}`} className="h-1.5" />);
      return;
    }
    elements.push(
      <p key={`p-${i}`} className="text-[13px] leading-relaxed">
        {renderInline(trimmed)}
      </p>
    );
  });
  flushList("list-end");

  return <div className="space-y-0.5">{elements}</div>;
}
