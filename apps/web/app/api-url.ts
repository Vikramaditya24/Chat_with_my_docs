export function apiUrl(path: string) {
  return new URL(path, process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001");
}
