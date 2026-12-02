import { useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";

/** The two ways into a room: start one, or type the code of one. */
export function RoomForms() {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  const create = () => {
    let room = "";
    for (let i = 0; i < 4; i++) room += LETTERS[Math.floor(Math.random() * LETTERS.length)] ?? "A";
    void navigate({ to: "/room/$code", params: { code: room }, search: { seat: 1 } });
  };

  const join = (e: FormEvent) => {
    e.preventDefault();
    if (code.length !== 4) {
      setError("Room codes are 4 letters.");
      return;
    }
    void navigate({ to: "/room/$code", params: { code }, search: {} });
  };

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <section className="flex flex-col gap-3 rounded-lg border border-border bg-secondary p-4">
        <h2 className="text-base font-semibold">Start a room</h2>
        <p className="text-xs text-muted-foreground">You get a 4-letter code. Your screen is the first one, on the left.</p>
        <button type="button" onClick={create} className="mt-auto rounded bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
          Create room
        </button>
      </section>

      <form onSubmit={join} className="flex flex-col gap-3 rounded-lg border border-border bg-secondary p-4">
        <h2 className="text-base font-semibold">Join a room</h2>
        <label htmlFor="room-code" className="text-xs text-muted-foreground">
          Type the code from another laptop. Your screen joins the row to the right of the ones already there.
        </label>
        <input
          id="room-code"
          value={code}
          onChange={(e) => {
            setError(null);
            setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4));
          }}
          placeholder="ABCD"
          autoComplete="off"
          className="rounded border border-input border-b-2 border-b-primary bg-window px-3 py-2 font-mono text-xl tracking-[0.4em] uppercase outline-hidden"
        />
        {error && <p className="text-xs font-semibold text-danger">{error}</p>}
        <button type="submit" className="rounded border border-input bg-window px-4 py-2 text-sm font-semibold hover:bg-accent">
          Join room
        </button>
      </form>
    </div>
  );
}
