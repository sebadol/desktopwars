import { ClientOnly, createFileRoute } from "@tanstack/react-router";

import { ArViewer } from "@/components/game/ArViewer";

export const Route = createFileRoute("/ar/$code")({
  head: () => ({
    meta: [
      { title: "Deskfall — phone view" },
      { name: "description", content: "Watch a Deskfall match through your phone's camera." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Deskfall — phone view" },
      { property: "og:description", content: "Watch a Deskfall match through your phone's camera." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ArPage,
});

function ArPage() {
  const { code } = Route.useParams();
  const room = code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || "ROOM";
  return (
    <ClientOnly fallback={<div className="fixed inset-0 bg-ink" />}>
      <ArViewer key={room} code={room} />
    </ClientOnly>
  );
}
