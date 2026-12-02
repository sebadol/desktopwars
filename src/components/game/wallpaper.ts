import wallpaper from "@/assets/deskfall-wallpaper.jpg.asset.json";

export const WALLPAPER_URL = wallpaper.url;

/** The desktop picture; the `win-wallpaper` class shows through until it has loaded. */
export const WALLPAPER_STYLE = {
  backgroundImage: `url(${wallpaper.url})`,
  backgroundSize: "cover",
  backgroundPosition: "center",
} as const;
