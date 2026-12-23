import ast
import io
import json
import sys
import tokenize
from pathlib import Path


def is_text(node: ast.stmt) -> bool:
    return isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant) and isinstance(node.value.value, str)


def bodies(tree: ast.AST) -> list[tuple[ast.AST, list[ast.stmt]]]:
    found: list[tuple[ast.AST, list[ast.stmt]]] = []
    for node in ast.walk(tree):
        for field in ("body", "orelse", "finalbody"):
            body = getattr(node, field, None)
            if isinstance(body, list) and body:
                found.append((node, body))
    return found


def spans(text: str) -> list[list[object]]:
    out: list[list[object]] = []
    for t in tokenize.generate_tokens(io.StringIO(text).readline):
        if t.type == tokenize.COMMENT:
            out.append([*t.start, *t.end, "shebang" if t.start == (1, 0) and t.string.startswith("#!") else "line"])
    lines = text.split("\n")

    def column(line: int, offset: int) -> int:
        return len(lines[line - 1].encode()[:offset].decode())

    for node, body in bodies(ast.parse(text)):
        bare = all(is_text(s) for s in body)
        for i, s in enumerate(body):
            if not is_text(s):
                continue
            kind = "moduledoc" if isinstance(node, ast.Module) and i == 0 else "onlydoc" if bare and i == 0 else "doc"
            if isinstance(node, ast.Module) and i:
                kind = "doc"
            end, stop = s.end_lineno or s.lineno, s.end_col_offset or 0
            out.append([s.lineno, column(s.lineno, s.col_offset), end, column(end, stop), kind])
    return out


def shape(text: str) -> str:
    tree = ast.parse(text)
    for _, body in bodies(tree):
        body[:] = [s for s in body if not is_text(s) and ast.dump(s) != "Expr(value=Constant(value=Ellipsis))"]
    return ast.dump(tree)


if sys.argv[1] == "spans":
    paths = [p for p in sys.stdin.read().split("\n") if p]
    json.dump({p: spans(Path(p).read_bytes().decode()) for p in paths}, sys.stdout)
elif sys.argv[1] == "text":
    json.dump(spans(sys.stdin.read()), sys.stdout)
else:
    before, after = json.load(sys.stdin)
    try:
        same = shape(before) == shape(after)
    except SyntaxError as e:
        sys.exit(f"it no longer parses: {e}")
    sys.exit(0 if same else "the code changed")
