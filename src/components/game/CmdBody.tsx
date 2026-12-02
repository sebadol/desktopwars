import { useEffect, useRef, useState } from "react";

import { appName } from "@/game/skin";
import { useSkin } from "./skin";

/** Command Prompt: a line is typed, Enter runs it, the answer is printed underneath. */
export function CmdBody({ onRun }: { onRun: (line: string) => string[] | "clear" }) {
  const skin = useSkin();
  const PROMPT = skin === "mac" ? "deskfall ~ %" : "C:\\Deskfall>";
  const [lines, setLines] = useState<string[]>(() => [`Deskfall ${appName(skin, "cmd")}. Type help.`]);
  const [text, setText] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [lines]);
  return (
    <div
      className="flex h-full flex-col overflow-y-auto rounded-sm bg-ink p-2 font-mono text-[11px] leading-relaxed text-primary-foreground"
      data-testid="cmd"
      onPointerDown={(e) => {
        // A click anywhere in the window puts the cursor on the command line.
        const input = e.currentTarget.querySelector("input");
        if (e.target !== input) {
          e.preventDefault();
          input?.focus();
        }
      }}
    >
      {lines.map((line, i) => (
        <div key={i} className="break-words whitespace-pre-wrap">
          {line}
        </div>
      ))}
      <div ref={endRef} className="flex items-center gap-1.5">
        <span className="shrink-0">{PROMPT}</span>
        <input
          aria-label="Command"
          value={text}
          maxLength={60}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            const out = onRun(text);
            setLines((old) => (out === "clear" ? [] : [...old, `${PROMPT} ${text}`, ...out].slice(-60)));
            setText("");
          }}
          className="min-w-0 flex-1 bg-transparent caret-primary-foreground outline-hidden select-text"
        />
      </div>
    </div>
  );
}
