import { theme, packedColor } from '../themes/index.ts';
import type { ThemeName } from '../core/types.ts';
export function escapeXml(value: string): string {
  return Array.from(value, (c) => {
    const n = c.codePointAt(0)!;
    return n === 9 ||
      n === 10 ||
      n === 13 ||
      (n >= 32 && n <= 0xd7ff) ||
      (n >= 0xe000 && n <= 0xfffd) ||
      (n >= 0x10000 && n <= 0x10ffff)
      ? c
      : '\uFFFD';
  })
    .join('')
    .replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!,
    );
}
export function svg(width: number, height: number, title: string, content: string): string {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    width +
    '" height="' +
    height +
    '" viewBox="0 0 ' +
    width +
    ' ' +
    height +
    '" role="img"><title>' +
    escapeXml(title) +
    '</title>' +
    content +
    '</svg>'
  );
}
export function card(width: number, height: number, title: string, name: ThemeName, content: string): string {
  const t = theme(name);
  return svg(
    width,
    height,
    title,
    '<rect x=".5" y=".5" width="' +
      (width - 1) +
      '" height="' +
      (height - 1) +
      '" rx="8" fill="' +
      t.bg +
      '" stroke="' +
      t.border +
      '"/><g font-family="system-ui, -apple-system, sans-serif" fill="' +
      t.fg +
      '">' +
      content +
      '</g>',
  );
}
export function pixelSvg(
  pixels: Uint32Array,
  width: number,
  height: number,
  title: string,
  palette: ThemeName | boolean = false,
): string {
  const background = theme(
    typeof palette === 'boolean' ? (palette ? 'dark' : 'light') : palette,
  ).pixelBackground;
  const backdrop = packedColor(background);
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height > 262144 ||
    pixels.length !== width * height
  )
    throw new Error('Invalid raster');
  const paths = new Map<number, string[]>();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; ) {
      const c = pixels[y * width + x];
      let end = x + 1;
      while (end < width && pixels[y * width + end] === c) end++;
      if (c >>> 24 !== 0 && c !== backdrop) {
        const list = paths.get(c) ?? [];
        list.push(`M${x} ${y}h${end - x}v1h-${end - x}z`);
        paths.set(c, list);
      }
      x = end;
    }
  }
  const hex = (c: number) =>
    `#${[c & 255, (c >>> 8) & 255, (c >>> 16) & 255].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
  return svg(
    width,
    height,
    title,
    '<rect width="100%" height="100%" fill="' +
      background +
      '"/><g shape-rendering="crispEdges">' +
      [...paths]
        .map(
          ([c, p]) =>
            '<path fill="' +
            hex(c) +
            '"' +
            (c >>> 24 < 255 ? ` fill-opacity="${((c >>> 24) / 255).toFixed(6)}"` : '') +
            ' d="' +
            p.join('') +
            '"/>',
        )
        .join('') +
      '</g>',
  );
}
