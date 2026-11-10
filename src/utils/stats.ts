export interface MarkdownStats {
  characters: number;
  words: number;
}

function isWhitespaceCode(code: number): boolean {
  return code <= 32
    || code === 160
    || code === 5760
    || (code >= 8192 && code <= 8202)
    || code === 8232
    || code === 8233
    || code === 8239
    || code === 8287
    || code === 12288;
}

/**
 * Counts words in the given text using Unicode-aware whitespace rules.
 * A word is any contiguous sequence of non-whitespace characters.
 */
export function countWords(text: string): number {
  let wordCount = 0;
  let isInsideWord = false;

  for (let index = 0; index < text.length; index += 1) {
    if (isWhitespaceCode(text.charCodeAt(index))) {
      isInsideWord = false;
    } else if (!isInsideWord) {
      wordCount += 1;
      isInsideWord = true;
    }
  }

  return wordCount;
}

/**
 * Counts characters by Unicode code point so astral characters such as emoji
 * count once instead of twice.
 */
export function countCharacters(text: string): number {
  let characterCount = 0;

  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);

    if (code >= 0xd800 && code <= 0xdbff) {
      const nextCode = text.charCodeAt(index + 1);
      if (nextCode >= 0xdc00 && nextCode <= 0xdfff) index += 1;
    }

    characterCount += 1;
  }

  return characterCount;
}
