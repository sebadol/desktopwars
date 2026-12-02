/**
 * True on Lovable's private preview addresses, which ask every visitor to sign in to Lovable.
 * The published address does not, so links meant for other people's phones should come from there.
 */
export function isPreviewHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  const first = host.split(".")[0] ?? "";
  if (host.endsWith(".lovableproject.com") || host.endsWith(".lovableproject-dev.com")) return true;
  if (!/\.(lovable\.app|gpt-eng\.com|gptengineer\.run)$/.test(host)) return false;
  return /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/.test(first) || /^live--[0-9a-f-]{36}/.test(first) || /^project--.+-dev$/.test(first);
}
