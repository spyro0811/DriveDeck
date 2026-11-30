// Fit phrases to the actual miniplayer width without dropping any words.
export function splitLyricPhrases(text, width, measure) {
  if (!(width > 0)) return [];
  const phrases = [];
  for (const row of String(text).split(/\n/)) {
    let phrase = '';
    for (const word of row.trim().split(/\s+/).filter(Boolean)) {
      const candidate = phrase ? phrase + ' ' + word : word;
      if (measure(candidate) <= width) { phrase = candidate; continue; }
      if (phrase) { phrases.push(phrase); phrase = ''; }
      if (measure(word) <= width) { phrase = word; continue; }
      const letters = typeof Intl.Segmenter === 'function'
        ? [...new Intl.Segmenter(undefined, {granularity:'grapheme'}).segment(word)].map(part => part.segment)
        : Array.from(word);
      for (const letter of letters) {
        if (phrase && measure(phrase + letter) > width) { phrases.push(phrase); phrase = ''; }
        phrase += letter;
      }
    }
    if (phrase) phrases.push(phrase);
  }
  return phrases;
}

// Standard LRC supplies line timestamps. Phrase/word pacing between them is estimated.
export function miniLyricFrame(phrases, progress) {
  if (!phrases.length) return { index:-1, text:'', progress:0 };
  const weights = phrases.map(text => Math.max(1, Array.from(text.replace(/\s/g, '')).length));
  const total = weights.reduce((sum, value) => sum + value, 0);
  const position = Math.max(0, Math.min(1, progress)) * total;
  let start = 0;
  for (let index = 0; index < phrases.length; index++) {
    const end = start + weights[index];
    if (position < end || index === phrases.length - 1) return {
      index, text:phrases[index], progress:Math.max(0, Math.min(1, (position-start)/weights[index])),
    };
    start = end;
  }
}
