export function parseHeaderPartsFromText(headerText: string): {
  level: number
  vocation: string
  sex: string
} {
  const parts = headerText.split(' | ').map((s) => s.trim())
  const characterInfo = parts[0] ?? ''
  const vocation = parts[1] ?? ''
  const sexRaw = parts[2] ?? ''
  const levelMatch = characterInfo.match(/:\s*(\d+)/)
  const level = levelMatch ? Number(levelMatch[1]) : 0
  const vocationClean = vocation.replace(/^vocation:\s*/i, '').trim()
  const sex = sexRaw.toLowerCase().includes('female') ? 'female' : 'male'
  return { level, vocation: vocationClean, sex }
}