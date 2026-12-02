import { useState } from "react";

import { LETTER_MAX, SPECIAL_WORDS, WEAPON_TYPES } from "@/game/world";

const WORDS = [...WEAPON_TYPES, ...SPECIAL_WORDS].join(", ");

/** Notepad: typed letters drop onto the desktop as blocks; special words become items and weapons. */
export function NotepadBody({ onDrop }: { onDrop: (text: string) => boolean }) {
  const [text, setText] = useState("");
  const drop = () => {
    if (text.trim() && onDrop(text)) setText("");
  };
  return (
    <div className="flex h-full flex-col gap-2 text-xs">
      <textarea
        aria-label="Notepad text"
        value={text}
        maxLength={LETTER_MAX}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            drop();
          }
        }}
        placeholder="Type here…"
        className="min-h-0 flex-1 resize-none rounded border border-border bg-file p-2 font-mono text-sm outline-hidden focus:border-primary"
      />
      <div className="flex shrink-0 items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-muted-foreground" title={`Try: ${WORDS}`}>
          Try: {WORDS}
        </span>
        <button
          type="button"
          onClick={drop}
          className="shrink-0 rounded bg-primary px-2.5 py-1 font-semibold text-primary-foreground hover:bg-primary/90"
        >
          Drop text
        </button>
      </div>
    </div>
  );
}
