/** Vite `base` (always ends with `/`). */
export function assetUrl(path: string): string {
  const base = import.meta.env.BASE_URL || '/'
  const cleaned = path.replace(/^\//, '')
  return `${base}${cleaned}`
}

/** React Router basename without trailing slash (except root). */
export function routerBasename(): string {
  const base = import.meta.env.BASE_URL || '/'
  if (base === '/') return '/'
  return base.replace(/\/$/, '')
}
