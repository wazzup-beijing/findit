// GitHub Pages serves the client; the authenticated API may run on another origin.
const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? ''
export const isRemoteApi = Boolean(apiBase)

export function apiUrl(path: string) {
  return `${apiBase}/api/${path}`
}
