export function getLeadingIndentColumns(text: string, tabSize: number): number {
  let col = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\t") {
      col += tabSize - (col % tabSize);
    } else if (ch === " ") {
      col += 1;
    } else {
      break;
    }
  }

  return col;
}

export function getIndentPrefixLength(
  text: string,
  maxColumns: number,
  tabSize: number
): number {
  if (maxColumns <= 0) {
    return 0;
  }

  let col = 0;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];
    let nextCol: number;

    if (ch === "\t") {
      nextCol = col + (tabSize - (col % tabSize));
    } else if (ch === " ") {
      nextCol = col + 1;
    } else {
      break;
    }

    if (nextCol > maxColumns) {
      break;
    }

    col = nextCol;
    i++;
  }

  return i;
}
