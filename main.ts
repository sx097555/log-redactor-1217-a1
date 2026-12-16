// Fastest Log Secret Redactor: mask API keys, emails and card numbers.
//
// The three passes run in the brief's order, each on the text the previous
// pass produced: keys, then emails, then cards. The text is handled as
// latin1 (one char per byte) so every non-sensitive byte — CRLF, a final
// line with no line end, non-ASCII UTF-8 bytes — is written back exactly;
// all pattern characters are ASCII, so byte-wise and text-wise agree.
//
// Keys and cards use the brief's regular expressions directly. The email
// pattern as a regex is the slow pass by far (it backtracks at nearly
// every word), so emails are found by anchoring on '@' instead, with
// exactly the regex's leftmost-match semantics:
//   - a match's local part is the maximal run of local-part characters
//     ending right before '@' (any shorter local part would leave a
//     local character where the regex needs '@'), starting no earlier
//     than the end of the previous match;
//   - the domain part is the maximal run of domain characters after
//     '@', and the regex's greedy backtracking picks the rightmost dot
//     in that run that has at least one domain character before it and
//     at least two letters after it, taking all the letters that follow.
// This was fuzz-checked against the regex on tens of thousands of random
// inputs and timed on the practice log: ~10 ms against ~73 ms for three
// latin1 regex replaces and ~91 ms for the utf8 reference.
const { readdirSync, readFileSync, writeFileSync } = require('node:fs');

const LOCAL = new Uint8Array(256);
const DOMAIN = new Uint8Array(256);
const LETTER = new Uint8Array(256);
for (let c = 0; c < 256; c++) {
  const alnum = (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
  if (alnum || c === 46 || c === 95 || c === 37 || c === 43 || c === 45) LOCAL[c] = 1; // . _ % + -
  if (alnum || c === 46 || c === 45) DOMAIN[c] = 1; // . -
  if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) LETTER[c] = 1;
}

function maskEmails(t) {
  let idx = t.indexOf('@');
  if (idx < 0) return t;
  const parts = [];
  let last = 0;
  while (idx >= 0) {
    let start = idx;
    while (start > last && LOCAL[t.charCodeAt(start - 1)]) start--;
    if (start < idx) {
      let k = idx + 1;
      let dot = -1;
      while (k < t.length && DOMAIN[t.charCodeAt(k)]) {
        if (t.charCodeAt(k) === 46 && k >= idx + 2 && LETTER[t.charCodeAt(k + 1)] && LETTER[t.charCodeAt(k + 2)]) dot = k;
        k++;
      }
      if (dot >= 0) {
        let end = dot + 1;
        while (end < t.length && LETTER[t.charCodeAt(end)]) end++;
        parts.push(t.slice(last, start), '[EMAIL]');
        last = end;
        idx = t.indexOf('@', end);
        continue;
      }
    }
    idx = t.indexOf('@', idx + 1);
  }
  if (!parts.length) return t;
  parts.push(t.slice(last));
  return parts.join('');
}

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir).find((n) => n.endsWith('.in'));
const text = readFileSync(inDir + '/' + name, 'latin1');
const out = maskEmails(text.replace(/(?:[sp]k|mfk)_[A-Za-z0-9_-]{12,}/g, '[KEY]'))
  .replace(/\b\d{4}(?:[- ]?\d{4}){3}\b/g, '[CARD]');
writeFileSync(outDir + '/' + name.slice(0, -3) + '.out', out, 'latin1');
