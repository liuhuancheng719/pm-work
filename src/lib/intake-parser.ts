// Parse literal data only. Helpdesk may surround records with headings or list delimiters.
export function parseHelpdeskPythonDicts(rawText: string): Record<string, unknown>[] {
  let pos = 0;
  const fail = (): never => { throw new SyntaxError(`Helpdesk 数据格式错误（位置 ${pos}）`); };
  const whitespace = () => {
    while (pos < rawText.length && /\s/.test(rawText[pos])) pos++;
  };
  function take(char: string) {
    whitespace();
    if (rawText[pos] !== char) return false;
    pos++;
    return true;
  }
  function string(): string {
    const quote = rawText[pos++];
    if (quote !== "'" && quote !== '"') return fail();
    let out = "";
    const escapes: Record<string, string> = {
      n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", a: "\x07",
      "\\": "\\", "'": "'", '"': '"', "\n": "",
    };
    while (pos < rawText.length) {
      const char = rawText[pos++];
      if (char === quote) return out;
      if (char !== "\\") {
        out += char;
        continue;
      }
      const code = rawText[pos++];
      if (code === "x" || code === "u" || code === "U") {
        const size = code === "x" ? 2 : code === "u" ? 4 : 8;
        const hex = rawText.slice(pos, pos + size);
        if (hex.length !== size || !/^[\da-f]+$/i.test(hex)) return fail();
        const point = parseInt(hex, 16);
        if (point > 0x10ffff) return fail();
        out += String.fromCodePoint(point);
        pos += size;
      } else {
        out += escapes[code] ?? `\\${code}`;
      }
    }
    return fail();
  }
  function dict(depth: number): Record<string, unknown> {
    const entries: [string, unknown][] = [];
    while (!take("}")) {
      const key = string();
      if (!take(":")) return fail();
      entries.push([key, value(depth + 1)]);
      if (take("}")) break;
      if (!take(",")) return fail();
    }
    return Object.fromEntries(entries);
  }
  const atom = /None|True|False|[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y;
  function value(depth: number): unknown {
    if (depth > 128) return fail();
    if (take("{")) return dict(depth);
    const opening = rawText[pos];
    if (opening === "[" || opening === "(") {
      pos++;
      const closing = opening === "[" ? "]" : ")";
      const list: unknown[] = [];
      while (!take(closing)) {
        list.push(value(depth + 1));
        if (take(closing)) {
          // Parentheses without a comma group a single value in Python.
          if (opening === "(" && list.length === 1) return list[0];
          break;
        }
        if (!take(",")) return fail();
      }
      return list;
    }
    if (rawText[pos] === "'" || rawText[pos] === '"') return string();
    atom.lastIndex = pos;
    const token = atom.exec(rawText)?.[0];
    if (!token) return fail();
    pos = atom.lastIndex;
    if (token === "None") return null;
    if (token === "True") return true;
    if (token === "False") return false;
    const number = Number(token);
    return Number.isFinite(number) ? number : fail();
  }

  const records: Record<string, unknown>[] = [];
  for (;;) {
    const start = rawText.indexOf("{", pos);
    if (start < 0) return records;
    pos = start + 1;
    try {
      records.push(dict(0));
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
      pos = start + 1;
    }
  }
}
