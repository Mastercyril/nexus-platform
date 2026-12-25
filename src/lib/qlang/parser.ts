import { lex, QLangError, type Token } from "./lexer.ts";

export type Expr =
  | { kind: "literal"; value: number | string | boolean }
  | { kind: "ident"; name: string }
  | { kind: "unary"; op: string; expr: Expr }
  | { kind: "binary"; op: string; left: Expr; right: Expr }
  | { kind: "call"; callee: Expr; args: Expr[] }
  | { kind: "index"; target: Expr; index: Expr }
  | { kind: "array"; items: Expr[] }
  | { kind: "pipeline"; left: Expr; right: Expr };

export type Stmt =
  | { kind: "let"; name: string; expr: Expr }
  | { kind: "assign"; name: string; expr: Expr }
  | { kind: "fn"; name: string; params: string[]; body: Stmt[] }
  | { kind: "if"; test: Expr; then: Stmt[]; else?: Stmt[] }
  | { kind: "while"; test: Expr; body: Stmt[] }
  | { kind: "for"; name: string; start: Expr; end: Expr; body: Stmt[] }
  | { kind: "return"; expr?: Expr }
  | { kind: "expr"; expr: Expr }
  | { kind: "qreg"; name: string; size: number }
  | { kind: "gate"; name: "h" | "x" | "ry" | "cx"; args: Expr[] }
  | { kind: "measure"; target: Expr };

export type Program = { kind: "program"; body: Stmt[] };

class Parser {
  tokens: Token[];
  i = 0;
  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }
  peek() {
    return this.tokens[this.i];
  }
  at(value: string) {
    const t = this.peek();
    return t.value === value;
  }
  eat(value?: string) {
    const t = this.peek();
    if (value && t.value !== value) throw new QLangError(`Expected '${value}', got '${t.value || t.type}'`, t.line, t.col);
    this.i += 1;
    return t;
  }
  match(value: string) {
    if (this.at(value)) {
      this.eat();
      return true;
    }
    return false;
  }

  parse(): Program {
    const body: Stmt[] = [];
    while (this.peek().type !== "eof") body.push(this.stmt());
    return { kind: "program", body };
  }

  block(): Stmt[] {
    this.eat("{");
    const body: Stmt[] = [];
    while (!this.at("}") && this.peek().type !== "eof") body.push(this.stmt());
    this.eat("}");
    return body;
  }

  stmt(): Stmt {
    const t = this.peek();
    if (t.value === "let") {
      this.eat("let");
      const name = this.eatIdent();
      this.eat("=");
      return { kind: "let", name, expr: this.expr() };
    }
    if (t.value === "fn") {
      this.eat("fn");
      const name = this.eatIdent();
      this.eat("(");
      const params: string[] = [];
      if (!this.at(")")) {
        params.push(this.eatIdent());
        while (this.match(",")) params.push(this.eatIdent());
      }
      this.eat(")");
      return { kind: "fn", name, params, body: this.block() };
    }
    if (t.value === "if") {
      this.eat("if");
      const test = this.expr();
      const then = this.block();
      let otherwise: Stmt[] | undefined;
      if (this.match("else")) otherwise = this.at("if") ? [this.stmt()] : this.block();
      return { kind: "if", test, then, else: otherwise };
    }
    if (t.value === "while") {
      this.eat("while");
      const test = this.expr();
      return { kind: "while", test, body: this.block() };
    }
    if (t.value === "for") {
      this.eat("for");
      const name = this.eatIdent();
      this.eat("in");
      const start = this.expr();
      this.eat("..");
      const end = this.expr();
      return { kind: "for", name, start, end, body: this.block() };
    }
    if (t.value === "return") {
      this.eat("return");
      if (this.at("}") || this.peek().type === "eof") return { kind: "return" };
      return { kind: "return", expr: this.expr() };
    }
    if (t.value === "qreg") {
      this.eat("qreg");
      const name = this.eatIdent();
      this.eat("[");
      const sizeTok = this.eat();
      if (sizeTok.type !== "number") throw new QLangError("qreg size must be a number", sizeTok.line, sizeTok.col);
      this.eat("]");
      return { kind: "qreg", name, size: Number(sizeTok.value) };
    }
    if (t.value === "h" || t.value === "x" || t.value === "ry" || t.value === "cx") {
      const next = this.tokens[this.i + 1];
      const gateLike = next && (next.type === "ident" || next.type === "keyword" || next.value === "(");
      if (gateLike) {
        const name = this.eat().value as "h" | "x" | "ry" | "cx";
        const args: Expr[] = [];
        args.push(this.expr());
        while (this.match(",")) args.push(this.expr());
        return { kind: "gate", name, args };
      }
    }
    if (t.value === "measure") {
      const next = this.tokens[this.i + 1];
      if (next && next.type !== "eof" && next.value !== "}" && next.value !== ")") {
        this.eat("measure");
        return { kind: "measure", target: this.expr() };
      }
    }
    if (t.type === "ident" && this.tokens[this.i + 1]?.value === "=") {
      const name = this.eatIdent();
      this.eat("=");
      return { kind: "assign", name, expr: this.expr() };
    }
    return { kind: "expr", expr: this.expr() };
  }

  eatIdent() {
    const t = this.peek();
    if (t.type !== "ident" && t.type !== "keyword") throw new QLangError("Expected identifier", t.line, t.col);
    this.i += 1;
    return t.value;
  }

  expr(): Expr {
    return this.pipeline();
  }
  pipeline(): Expr {
    let left = this.or();
    while (this.match("|>")) left = { kind: "pipeline", left, right: this.or() };
    return left;
  }
  or(): Expr {
    let left = this.and();
    while (this.match("or") || this.match("||")) left = { kind: "binary", op: "or", left, right: this.and() };
    return left;
  }
  and(): Expr {
    let left = this.cmp();
    while (this.match("and") || this.match("&&")) left = { kind: "binary", op: "and", left, right: this.cmp() };
    return left;
  }
  cmp(): Expr {
    let left = this.add();
    while (["==", "!=", "<", ">", "<=", ">="].includes(this.peek().value)) {
      const op = this.eat().value;
      left = { kind: "binary", op, left, right: this.add() };
    }
    return left;
  }
  add(): Expr {
    let left = this.mul();
    while (this.at("+") || this.at("-")) {
      const op = this.eat().value;
      left = { kind: "binary", op, left, right: this.mul() };
    }
    return left;
  }
  mul(): Expr {
    let left = this.unary();
    while (this.at("*") || this.at("/") || this.at("%")) {
      const op = this.eat().value;
      left = { kind: "binary", op, left, right: this.unary() };
    }
    return left;
  }
  unary(): Expr {
    if (this.at("-") || this.at("not") || this.at("!")) {
      const op = this.eat().value;
      return { kind: "unary", op, expr: this.unary() };
    }
    return this.call();
  }
  call(): Expr {
    let expr = this.primary();
    while (true) {
      if (this.match("(")) {
        const args: Expr[] = [];
        if (!this.at(")")) {
          args.push(this.expr());
          while (this.match(",")) args.push(this.expr());
        }
        this.eat(")");
        expr = { kind: "call", callee: expr, args };
        continue;
      }
      if (this.match("[")) {
        const index = this.expr();
        this.eat("]");
        expr = { kind: "index", target: expr, index };
        continue;
      }
      break;
    }
    return expr;
  }
  primary(): Expr {
    const t = this.peek();
    if (t.type === "number") {
      this.eat();
      return { kind: "literal", value: Number(t.value) };
    }
    if (t.type === "string") {
      this.eat();
      return { kind: "literal", value: t.value };
    }
    if (t.value === "true" || t.value === "false") {
      this.eat();
      return { kind: "literal", value: t.value === "true" };
    }
    if (t.type === "ident" || t.type === "keyword") {
      this.eat();
      return { kind: "ident", name: t.value };
    }
    if (this.match("(")) {
      const expr = this.expr();
      this.eat(")");
      return expr;
    }
    if (this.match("[")) {
      const items: Expr[] = [];
      if (!this.at("]")) {
        items.push(this.expr());
        while (this.match(",")) items.push(this.expr());
      }
      this.eat("]");
      return { kind: "array", items };
    }
    throw new QLangError(`Unexpected token '${t.value || t.type}'`, t.line, t.col);
  }
}

export function parse(source: string): Program {
  return new Parser(lex(source)).parse();
}
