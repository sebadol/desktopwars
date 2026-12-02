import { ClientOnly, createFileRoute } from "@tanstack/react-router";

import { RoomGame, seatFromSearch } from "@/components/game/RoomGame";
import { WALLPAPER_URL } from "@/components/game/wallpaper";

export const Route = createFileRoute("/room/$code")({
  validateSearch: seatFromSearch,
  head: () => ({
    meta: [
      { title: "Deskfall — match in progress" },
      { name: "description", content: "A Deskfall match across linked screens." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Deskfall — match in progress" },
      { property: "og:description", content: "A Deskfall match across linked screens." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "preload", as: "image", href: WALLPAPER_URL }],
  }),
  component: RoomPage,
});

function RoomPage() {
  const { code } = Route.useParams();
  const { seat } = Route.useSearch();
  const room = code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || "ROOM";
  return (
    <ClientOnly fallback={<div className="fixed inset-0 bg-ink" />}>
      <RoomGame key={room} code={room} seat={seat === undefined ? null : seat - 1} />
    </ClientOnly>
  );
}
