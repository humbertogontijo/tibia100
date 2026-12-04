/** URL under the Vite `base` (GitHub Pages project path). */
export function assetUrl(path: string): string {
  const base = import.meta.env.BASE_URL || '/'
  return `${base}${path.replace(/^\//, '')}`
}

/** React Router basename (no trailing slash except root). */
export function routerBasename(): string {
  const base = import.meta.env.BASE_URL || '/'
  return base === '/' ? '/' : base.replace(/\/$/, '')
}

/** Absolute URL of an in-app route, for share links. */
export function appUrl(route: string): string {
  return `${location.origin}${assetUrl(route)}`
}
