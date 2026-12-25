/** Generated from src/lib/qlang/lexer.ts by scripts/emit-api-runtime.mjs. Do not edit by hand. */
const KEYWORDS = new Set([
    "let",
    "fn",
    "if",
    "else",
    "while",
    "for",
    "in",
    "return",
    "true",
    "false",
    "and",
    "or",
    "not",
    "qreg",
    "h",
    "x",
    "ry",
    "cx",
    "measure",
]);
const TWO = new Set(["==", "!=", "<=", ">=", "|>", "..", "&&", "||"]);
export class QLangError extends Error {
    line;
    col;
    constructor(message, line = 1, col = 1) {
        super(`${message} (${line}:${col})`);
        this.name = "QLangError";
        this.line = line;
        this.col = col;
    }
}
export function lex(source) {
    const src = String(source || "");
    const tokens = [];
    let i = 0;
    let line = 1;
    let col = 1;
    const peek = (n = 0) => src[i + n] || "";
    const advance = () => {
        const ch = src[i++] || "";
        if (ch === "\n") {
            line += 1;
            col = 1;
        }
        else {
            col += 1;
        }
        return ch;
    };
    while (i < src.length) {
        const ch = peek();
        if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
            advance();
            continue;
        }
        if (ch === "#") {
            while (i < src.length && peek() !== "\n")
                advance();
            continue;
        }
        const startLine = line;
        const startCol = col;
        if (ch === '"' || ch === "'") {
            const quote = advance();
            let value = "";
            while (i < src.length && peek() !== quote) {
                if (peek() === "\\") {
                    advance();
                    const esc = advance();
                    value += esc === "n" ? "\n" : esc === "t" ? "\t" : esc;
                }
                else {
                    value += advance();
                }
            }
            if (peek() !== quote)
                throw new QLangError("Unclosed string", startLine, startCol);
            advance();
            tokens.push({ type: "string", value, line: startLine, col: startCol });
            continue;
        }
        if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(peek(1)))) {
            let value = "";
            while (/[0-9]/.test(peek()))
                value += advance();
            if (peek() === "." && /[0-9]/.test(peek(1))) {
                value += advance();
                while (/[0-9]/.test(peek()))
                    value += advance();
            }
            tokens.push({ type: "number", value, line: startLine, col: startCol });
            continue;
        }
        if (/[A-Za-z_]/.test(ch)) {
            let value = "";
            while (/[A-Za-z0-9_]/.test(peek()))
                value += advance();
            tokens.push({
                type: KEYWORDS.has(value) ? "keyword" : "ident",
                value,
                line: startLine,
                col: startCol,
            });
            continue;
        }
        const two = ch + peek(1);
        if (TWO.has(two)) {
            advance();
            advance();
            tokens.push({ type: "op", value: two, line: startLine, col: startCol });
            continue;
        }
        if ("+-*/%<>=!(){}[],.:".includes(ch)) {
            advance();
            tokens.push({ type: "op", value: ch, line: startLine, col: startCol });
            continue;
        }
        throw new QLangError(`Unexpected character '${ch}'`, startLine, startCol);
    }
    tokens.push({ type: "eof", value: "", line, col });
    return tokens;
}
