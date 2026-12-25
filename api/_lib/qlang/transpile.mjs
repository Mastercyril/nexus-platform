/** Generated from src/lib/qlang/transpile.ts by scripts/emit-api-runtime.mjs. Do not edit by hand. */
function jsExpr(expr) {
    switch (expr.kind) {
        case "literal":
            return typeof expr.value === "string" ? JSON.stringify(expr.value) : String(expr.value);
        case "ident":
            return expr.name;
        case "unary":
            return `(${expr.op === "not" || expr.op === "!" ? "!" : "-"}${jsExpr(expr.expr)})`;
        case "binary": {
            const op = expr.op === "and" ? "&&" : expr.op === "or" ? "||" : expr.op;
            return `(${jsExpr(expr.left)} ${op} ${jsExpr(expr.right)})`;
        }
        case "call":
            return `${jsExpr(expr.callee)}(${expr.args.map(jsExpr).join(", ")})`;
        case "index":
            return `${jsExpr(expr.target)}[${jsExpr(expr.index)}]`;
        case "array":
            return `[${expr.items.map(jsExpr).join(", ")}]`;
        case "pipeline":
            if (expr.right.kind === "call") {
                return `${jsExpr(expr.right.callee)}(${jsExpr(expr.left)}, ${expr.right.args.map(jsExpr).join(", ")})`;
            }
            return `${jsExpr(expr.right)}(${jsExpr(expr.left)})`;
    }
}
function pyExpr(expr) {
    switch (expr.kind) {
        case "literal":
            return typeof expr.value === "string" ? JSON.stringify(expr.value) : expr.value === true ? "True" : expr.value === false ? "False" : String(expr.value);
        case "ident":
            return expr.name;
        case "unary":
            return `(${expr.op === "not" || expr.op === "!" ? "not " : "-"}${pyExpr(expr.expr)})`;
        case "binary": {
            const op = expr.op === "and" ? "and" : expr.op === "or" ? "or" : expr.op === "==" ? "==" : expr.op;
            return `(${pyExpr(expr.left)} ${op} ${pyExpr(expr.right)})`;
        }
        case "call":
            return `${pyExpr(expr.callee)}(${expr.args.map(pyExpr).join(", ")})`;
        case "index":
            return `${pyExpr(expr.target)}[${pyExpr(expr.index)}]`;
        case "array":
            return `[${expr.items.map(pyExpr).join(", ")}]`;
        case "pipeline":
            if (expr.right.kind === "call") {
                return `${pyExpr(expr.right.callee)}(${pyExpr(expr.left)}, ${expr.right.args.map(pyExpr).join(", ")})`;
            }
            return `${pyExpr(expr.right)}(${pyExpr(expr.left)})`;
    }
}
function jsStmt(stmt, indent) {
    switch (stmt.kind) {
        case "let":
            return `${indent}let ${stmt.name} = ${jsExpr(stmt.expr)};`;
        case "assign":
            return `${indent}${stmt.name} = ${jsExpr(stmt.expr)};`;
        case "fn":
            return `${indent}function ${stmt.name}(${stmt.params.join(", ")}) {\n${stmt.body.map((s) => jsStmt(s, indent + "  ")).join("\n")}\n${indent}}`;
        case "if": {
            const els = stmt.else ? ` else {\n${stmt.else.map((s) => jsStmt(s, indent + "  ")).join("\n")}\n${indent}}` : "";
            return `${indent}if (${jsExpr(stmt.test)}) {\n${stmt.then.map((s) => jsStmt(s, indent + "  ")).join("\n")}\n${indent}}${els}`;
        }
        case "while":
            return `${indent}while (${jsExpr(stmt.test)}) {\n${stmt.body.map((s) => jsStmt(s, indent + "  ")).join("\n")}\n${indent}}`;
        case "for":
            return `${indent}for (let ${stmt.name} = ${jsExpr(stmt.start)}; ${stmt.name} < ${jsExpr(stmt.end)}; ${stmt.name}++) {\n${stmt.body.map((s) => jsStmt(s, indent + "  ")).join("\n")}\n${indent}}`;
        case "return":
            return `${indent}return${stmt.expr ? " " + jsExpr(stmt.expr) : ""};`;
        case "expr":
            return `${indent}${jsExpr(stmt.expr)};`;
        case "qreg":
            return `${indent}qreg(${JSON.stringify(stmt.name)}, ${stmt.size});`;
        case "gate":
            return `${indent}${stmt.name}(${stmt.args.map(jsExpr).join(", ")});`;
        case "measure":
            return `${indent}measure(${jsExpr(stmt.target)});`;
    }
}
function pyStmt(stmt, indent) {
    switch (stmt.kind) {
        case "let":
        case "assign":
            return `${indent}${stmt.name} = ${pyExpr(stmt.expr)}`;
        case "fn":
            return `${indent}def ${stmt.name}(${stmt.params.join(", ")}):\n${stmt.body.map((s) => pyStmt(s, indent + "    ")).join("\n") || indent + "    pass"}`;
        case "if": {
            const els = stmt.else ? `\n${indent}else:\n${stmt.else.map((s) => pyStmt(s, indent + "    ")).join("\n")}` : "";
            return `${indent}if ${pyExpr(stmt.test)}:\n${stmt.then.map((s) => pyStmt(s, indent + "    ")).join("\n")}${els}`;
        }
        case "while":
            return `${indent}while ${pyExpr(stmt.test)}:\n${stmt.body.map((s) => pyStmt(s, indent + "    ")).join("\n")}`;
        case "for":
            return `${indent}for ${stmt.name} in range(int(${pyExpr(stmt.start)}), int(${pyExpr(stmt.end)})):\n${stmt.body.map((s) => pyStmt(s, indent + "    ")).join("\n")}`;
        case "return":
            return `${indent}return${stmt.expr ? " " + pyExpr(stmt.expr) : ""}`;
        case "expr":
            return `${indent}${pyExpr(stmt.expr)}`;
        case "qreg":
            return `${indent}qreg(${JSON.stringify(stmt.name)}, ${stmt.size})`;
        case "gate":
            return `${indent}${stmt.name}(${stmt.args.map(pyExpr).join(", ")})`;
        case "measure":
            return `${indent}measure(${pyExpr(stmt.target)})`;
    }
}
export function transpileJs(program) {
    return [
        "// Generated by QLang. Local evaluation only.",
        "const pi = Math.PI;",
        ...program.body.map((s) => jsStmt(s, "")),
    ].join("\n");
}
export function transpilePython(program) {
    return [
        "# Generated by QLang. Local evaluation only.",
        "from math import pi, sin, cos, sqrt",
        ...program.body.map((s) => pyStmt(s, "")),
    ].join("\n");
}
export function transpileQasm(program, qasm) {
    if (qasm.includes("NOT A LIVE IBM JOB"))
        return qasm;
    return `OPENQASM 2.0;\ninclude "qelib1.inc";\n// NOT A LIVE IBM JOB\n` + qasm;
}
