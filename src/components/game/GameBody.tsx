import { useCallback, type PointerEvent as RPointerEvent } from "react";

import { GH, GW, type AppInput } from "@/game/apps/types";

/**
 * The inside of a game window: a canvas the match loop paints the game on, and the mouse of the
 * window's owner. It fills the window under the title bar, so the picture lines up with the
 * platforms the fighters stand on.
 */
export function GameBody({ id, title, register, onInput }: { id: string; title: string; register: (id: string, el: HTMLCanvasElement | null) => void; onInput: (e: AppInput) => void }) {
  const ref = useCallback((el: HTMLCanvasElement | null) => register(id, el), [id, register]);
  const send = (k: AppInput["k"], e: { clientX: number; clientY: number; currentTarget: HTMLCanvasElement }, b: 0 | 2) => {
    const r = e.currentTarget.getBoundingClientRect();
    onInput({ k, x: ((e.clientX - r.left) / r.width) * GW, y: ((e.clientY - r.top) / r.height) * GH, b });
  };
  const button = (e: RPointerEvent<HTMLCanvasElement>): 0 | 2 => (e.button === 2 ? 2 : 0);
  return (
    <canvas
      ref={ref}
      data-testid={`game-${id}`}
      role="img"
      aria-label={`${title} game`}
      width={GW * 2}
      height={GH * 2}
      className="absolute inset-x-0 top-8 bottom-0 block size-auto touch-none"
      style={{ width: "100%", height: "calc(100% - 2rem)" }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        send("down", e, button(e));
      }}
      onPointerMove={(e) => send("move", e, 0)}
      onPointerUp={(e) => send("up", e, button(e))}
      onContextMenu={(e) => e.preventDefault()}
      onWheel={(e) => send("turn", e, 0)}
    />
  );
}
