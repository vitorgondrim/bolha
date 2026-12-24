// Mede linhas com a fonte real antes de decidir se o título precisa diminuir.
export function countTitleLines(title, width, measure) {
  if (!title || width <= 0) return 0;
  let lines = 1;
  let line = '';
  for (const word of title.trim().split(/\s+/u)) {
    const candidate = line ? `${line} ${word}` : word;
    if (measure(candidate) <= width) {
      line = candidate;
      continue;
    }
    if (line) lines++;
    line = '';
    // Palavras sem espaços também podem quebrar, sem separar pares Unicode.
    for (const character of Array.from(word)) {
      if (line && measure(line + character) > width) {
        lines++;
        line = '';
      }
      line += character;
    }
  }
  return lines;
}

export function fitSceneTitle(title, width, baseSize, minimum, measureAtSize) {
  let size = baseSize;
  const length = Array.from(title).length;
  const targetLines = width >= 280 && length <= 32 ? 1
    : width < 280 && length > 38 ? 2 : 3;
  while (size > minimum && countTitleLines(title, width, text => measureAtSize(text, size)) > targetLines) {
    size = Math.max(minimum, size - 1);
  }
  return size;
}
