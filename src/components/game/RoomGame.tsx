import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";

import { isNetMsg } from "@/game/net";
import { MAX_SEATS, isSeat, type Side } from "@/game/world";
import { supabase } from "@/integrations/supabase/client";

import { DeskfallGame } from "./DeskfallGame";

/** A laptop listens to the room for this long before it takes a free seat. */
const LOOK_MS = 1300;
/** Without a connection after this long it stops waiting and takes its best guess. */
const LOOK_GIVE_UP_MS = 5000;
const seatKey = (code: string) => `deskfall-seat-${code}`;

function remembered(code: string): Side | null {
  try {
    const v = Number(window.sessionStorage.getItem(seatKey(code)) ?? "x");
    return isSeat(v) ? v : null;
  } catch {
    return null;
  }
}

type Stage = { k: "look" } | { k: "play"; side: Side } | { k: "full" };

/**
 * Finds this laptop's place in the row and then runs the match. A laptop that was given a seat
 * (`seat`) starts there; one that was not listens to the room for a moment and takes the lowest
 * free seat, or the one it had before a reload. Two laptops on one seat notice each other, and
 * the later one comes back here to pick again.
 */
export function RoomGame({ code, seat }: { code: string; seat: Side | null }) {
  const [cid] = useState(() => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);
  const [stage, setStage] = useState<Stage>(() => (seat !== null ? { k: "play", side: seat } : { k: "look" }));

  useEffect(() => {
    if (stage.k !== "look") return;
    let done = false;
    let timer = 0;
    const taken = new Set<Side>();
    const channel = supabase.channel(`deskfall-${code}`);
    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      window.clearTimeout(giveUp);
      // The game opens its own line to the room, so this one is closed first.
      void supabase.removeChannel(channel).then(() => {
        const before = remembered(code);
        let side: Side | null = before !== null && !taken.has(before) ? before : null;
        for (let s = 0; side === null && s < MAX_SEATS; s++) if (!taken.has(s)) side = s;
        setStage(side === null ? { k: "full" } : { k: "play", side });
      });
    };
    const giveUp = window.setTimeout(finish, LOOK_GIVE_UP_MS);
    channel
      .on("broadcast", { event: "s" }, ({ payload }) => {
        if (isNetMsg(payload) && payload.cid !== cid) taken.add(payload.side);
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED" && timer === 0) timer = window.setTimeout(finish, LOOK_MS);
      });
    return () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      window.clearTimeout(giveUp);
      void supabase.removeChannel(channel);
    };
  }, [stage.k, code, cid]);

  useEffect(() => {
    if (stage.k !== "play") return;
    try {
      window.sessionStorage.setItem(seatKey(code), String(stage.side));
    } catch {
      // Without storage a reload simply picks a seat again.
    }
  }, [stage, code]);

  const onClash = useCallback(() => {
    try {
      window.sessionStorage.removeItem(seatKey(code));
    } catch {
      // Nothing to forget.
    }
    setStage({ k: "look" });
  }, [code]);

  if (stage.k === "play") return <DeskfallGame key={`${code}-${stage.side}`} code={code} side={stage.side} cid={cid} onClash={onClash} />;
  return <SeatCard code={code} full={stage.k === "full"} />;
}

/** The card shown while a seat is being found, or when there is none. */
function SeatCard({ code, full }: { code: string; full: boolean }) {
  return (
    <div className={`fixed inset-0 flex items-center justify-center p-4 font-sans text-ink bg-ink`}>
      <div className="w-full max-w-sm rounded-lg bg-window p-6 text-center shadow-window" role="status" data-testid="seat-finder">
        {!full ? (
          <>
            <h1 className="text-lg font-semibold">Joining room {code}…</h1>
            <p className="mt-2 text-sm text-muted-foreground">Finding your place in the row of screens.</p>
          </>
        ) : (
          <>
            <h1 className="text-lg font-semibold">Room {code} is full</h1>
            <p className="mt-2 text-sm text-muted-foreground">A room takes {MAX_SEATS} laptops. Start a new room, or wait for someone to leave.</p>
            <Link to="/" className="mt-4 inline-block rounded bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
              Back
            </Link>
          </>
        )}
      </div>
    </div>
  );
}

/** Reads a seat from the address: `?seat=3`, or the older `?side=left` / `?side=right`. */
export function seatFromSearch(search: Record<string, unknown>): { seat?: number } {
  const n = Number(search["seat"]);
  if (Number.isInteger(n) && isSeat(n - 1)) return { seat: n };
  if (search["side"] === "left") return { seat: 1 };
  if (search["side"] === "right") return { seat: 2 };
  return {};
}
