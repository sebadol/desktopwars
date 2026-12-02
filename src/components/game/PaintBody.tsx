import { Eraser, Undo2 } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";

import { WEAPON_VARS } from "@/game/draw";
import { INK_MAX } from "@/game/world";

const SWATCH: Record<string, string> = { ink: "bg-ink", red: "bg-w-red", blue: "bg-w-blue", green: "bg-w-green" };

/** Paint: draw with the mouse, then export the drawing onto the desktop as a weapon. */
export function PaintBody({
  width,
  height,
  onExport,
  action = "Export to desktop",
}: {
  width: number;
  height: number;
  onExport: (strokes: number[][], color: string) => boolean;
  /** The label of the button that sends the drawing off. */
  action?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<number[][]>([]);
  const drawing = useRef(false);
  const [color, setColor] = useState("ink");
  const [ink, setInk] = useState(0);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.strokeStyle = getComputedStyle(canvas).getPropertyValue(WEAPON_VARS[color] ?? "--ink").trim();
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    for (const s of strokes.current) {
      for (let i = 0; i + 1 < s.length; i += 2) {
        const x = s[i] ?? 0;
        const y = s[i + 1] ?? 0;
        if (i === 0) {
          ctx.moveTo(x, y);
          if (s.length === 2) ctx.lineTo(x + 0.1, y);
        } else ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  }, [width, height, color, version]);

  // Enter sends the drawing off, like the button, unless the key belongs to a text box or a button.
  const exportRef = useRef<() => void>(() => {});
  exportRef.current = () => {
    if (strokes.current.length === 0) return;
    if (onExport(strokes.current, color)) {
      strokes.current = [];
      refresh();
    }
  };
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== "Enter" || e.repeat || (el !== null && ["TEXTAREA", "INPUT", "BUTTON"].includes(el.tagName))) return;
      exportRef.current();
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, []);

  const point = (e: RPointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.round(((e.clientX - rect.left) * width) / rect.width),
      y: Math.round(((e.clientY - rect.top) * height) / rect.height),
    };
  };
  const totalInk = () => {
    let total = 0;
    for (const s of strokes.current) {
      for (let i = 2; i + 1 < s.length; i += 2) {
        total += Math.hypot((s[i] ?? 0) - (s[i - 2] ?? 0), (s[i + 1] ?? 0) - (s[i - 1] ?? 0));
      }
    }
    return total;
  };
  const refresh = () => {
    setInk(totalInk());
    setVersion((v) => v + 1);
  };

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex shrink-0 items-center gap-1.5 text-xs">
        {Object.keys(SWATCH).map((key) => (
          <button
            key={key}
            type="button"
            aria-label={`Colour ${key}`}
            aria-pressed={color === key}
            onClick={() => setColor(key)}
            className={`size-5 rounded-full ${SWATCH[key] ?? ""} ${color === key ? "ring-2 ring-primary ring-offset-2" : ""}`}
          />
        ))}
        <button
          type="button"
          aria-label="Undo"
          className="ml-1 flex size-6 items-center justify-center rounded hover:bg-accent"
          onClick={() => {
            strokes.current.pop();
            refresh();
          }}
        >
          <Undo2 className="size-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Clear"
          className="flex size-6 items-center justify-center rounded hover:bg-accent"
          onClick={() => {
            strokes.current = [];
            refresh();
          }}
        >
          <Eraser className="size-3.5" aria-hidden="true" />
        </button>
        <span className="ml-auto flex items-center gap-1.5 text-muted-foreground">
          Ink
          <span className="h-1.5 w-14 overflow-hidden rounded-full bg-muted">
            <span className="block h-full bg-primary" style={{ width: `${Math.max(0, 100 - (ink / INK_MAX) * 100)}%` }} />
          </span>
        </span>
        <button
          type="button"
          className="rounded bg-primary px-2.5 py-1 font-semibold text-primary-foreground hover:bg-primary/90"
          onClick={() => {
            if (onExport(strokes.current, color)) {
              strokes.current = [];
              refresh();
            }
          }}
        >
          {action}
        </button>
      </div>
      <canvas
        ref={canvasRef}
        data-testid="paint-canvas"
        width={Math.max(2, Math.round(width * 2))}
        height={Math.max(2, Math.round(height * 2))}
        style={{ width, height }}
        className="shrink-0 cursor-crosshair touch-none rounded border border-border bg-file"
        onPointerDown={(e) => {
          if (totalInk() >= INK_MAX) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          const p = point(e);
          strokes.current.push([p.x, p.y]);
          refresh();
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const s = strokes.current[strokes.current.length - 1];
          if (!s) return;
          const p = point(e);
          const d = Math.hypot(p.x - (s[s.length - 2] ?? p.x), p.y - (s[s.length - 1] ?? p.y));
          if (d < 4) return;
          if (totalInk() + d > INK_MAX) {
            drawing.current = false;
            return;
          }
          s.push(p.x, p.y);
          refresh();
        }}
        onPointerUp={() => {
          drawing.current = false;
        }}
        onPointerCancel={() => {
          drawing.current = false;
        }}
      />
    </div>
  );
}
