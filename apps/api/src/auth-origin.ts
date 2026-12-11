const loopbackHosts = ["localhost", "127.0.0.1"];

export function allowedAuthOrigins(publicOrigin: URL): ReadonlySet<string> {
  const origins = new Set([publicOrigin.origin]);
  if (publicOrigin.protocol === "http:" && loopbackHosts.includes(publicOrigin.hostname)) {
    for (const host of loopbackHosts) {
      const localOrigin = new URL(publicOrigin.origin);
      localOrigin.hostname = host;
      origins.add(localOrigin.origin);
    }
  }
  return origins;
}
