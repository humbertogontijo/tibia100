export function slugifyName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/'/g, '')
    .replace(/`/g, '')
    .replace(/ /g, '_')
}