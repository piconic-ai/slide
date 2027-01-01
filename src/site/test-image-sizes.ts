/** What a browser takes from the sizes of a cover in a window, in pixels. */
export function toldIn(sizes: string, width: number, height: number) {
  const holds = (feature: string) => {
    const [name, value] = feature.slice(1, -1).split(': ') as [string, string]
    if (name === 'orientation')
      return (value === 'portrait') === height >= width
    const side = name.endsWith('width') ? width : height
    return name.startsWith('min')
      ? side >= parseInt(value)
      : side <= parseInt(value)
  }
  const rule = sizes
    .split(/, (?=\(m|\d+px$|calc|min\()/)
    .map((each) => /^((?:\([a-z-]+: [^)]+\)(?: and )?)*) ?(.+)$/.exec(each)!)
    .find(([, screen]) => screen!.split(' and ').filter(Boolean).every(holds))!
  const inPixels = rule[2]!
    .replace('calc', '')
    .replace(/([\d.]+)vw/g, (_, n) => `${(n * width) / 100}`)
    .replace(/([\d.]+)svh/g, (_, n) => `${(n * height) / 100}`)
    .replaceAll('px', '')
  const clamp = (least: number, value: number, most: number) =>
    Math.max(least, Math.min(value, most))
  return new Function('min', 'clamp', `return ${inPixels}`)(Math.min, clamp)
}
