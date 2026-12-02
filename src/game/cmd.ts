/** Power charges a Command Prompt command costs. */
export const RM_ONE_COST = 1;
export const RM_ALL_COST = 3;
export const CAT_COST = 1;

/** What a line typed into the Command Prompt asks for. */
export type Command =
  | { k: "empty" }
  | { k: "help" }
  | { k: "clear" }
  | { k: "ls" }
  | { k: "cat" }
  /** Delete one named file or folder, or (null) everything on the desktop. */
  | { k: "rm"; target: string | null }
  | { k: "unknown"; name: string };

const EVERYTHING = new Set(["", "*", "/", ".", "~", "/*", "c:", "c:\\"]);

/** Reads a typed line. `rm rf`, `rm -rf`, `rm -rf *` and `rm -rf /` all mean "delete everything". */
export function parseCommand(line: string): Command {
  const words = line.trim().split(/\s+/).filter(Boolean);
  const name = (words[0] ?? "").toLowerCase();
  if (name === "") return { k: "empty" };
  if (name === "help" || name === "?") return { k: "help" };
  if (name === "clear" || name === "cls") return { k: "clear" };
  if (name === "ls" || name === "dir") return { k: "ls" };
  if (name === "cat" || name === "meow") return { k: "cat" };
  if (name === "rm" || name === "del" || name === "rmdir") {
    const rest = words.slice(1).filter((w) => !w.startsWith("-") && !/^(rf|fr|r|f)$/i.test(w));
    const target = rest.join(" ").toLowerCase();
    return { k: "rm", target: EVERYTHING.has(target) ? null : target };
  }
  return { k: "unknown", name: words[0] ?? "" };
}

export const HELP_LINES = [
  "help          this list",
  "ls            the files on your desktop",
  "rm <file>     delete one file or folder (1 charge)",
  "rm -rf        delete every icon on your desktop (3 charges)",
  "cat           let a cat out; it spews words (1 charge)",
  "clear         wipe this window",
];
