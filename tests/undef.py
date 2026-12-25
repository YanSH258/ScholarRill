"""Static check for identifiers that are never declared in the built bootstrap.js.

The plugin has no bundler or type checker, and click handlers swallow exceptions, so a name that
does not exist (a renamed helper, a typo) only shows up as a button that silently does nothing.
This is a token-level scan, not a parser. A name counts as declared when it is declared at the top
level of the file, or inside one of the immediately-invoked function bodies (the modules) that the
reference itself sits in. It therefore finds names that are missing or private to another module,
not scope errors within one function. Run: python -I tests/undef.py
"""
from pathlib import Path
from zipfile import ZipFile
import json, re, sys

KEYWORDS = set("""async await break case catch class const continue debugger default delete do else export extends
  finally for function if import in instanceof let new return static super switch this throw try typeof var void while
  with yield of enum true false null""".split())
OPEN, CLOSE = {"(": ")", "[": "]", "{": "}"}, {")": "(", "]": "[", "}": "{"}
# a slash after one of these starts a regular expression literal; anywhere else it is division
REGEX_BEFORE = set("(,[{;=:!?&|+-*/%<>~^") | {"=>", "&&", "||", "??", "return", "typeof", "case", "do", "else", "in", "of",
                                                   "instanceof", "new", "delete", "yield", "await"}
METHOD_BEFORE = ("{", ",", ";", "}", "static", "async", "get", "set", "*")
OPERATORS = ("=>", "===", "!==", "==", "!=", "<=", ">=", "&&", "||", "??", "?.", "++", "--", "+=", "-=", "*=", "/=",
             "%=", "**", "<<", ">>", "&=", "|=", "^=", "...")
NUMBER = re.compile(r"0[xXoObB][0-9a-fA-F_]+n?|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?n?|\.\d[\d_]*")
NAME = re.compile(r"[\w$]+", re.UNICODE)
# JavaScript built-ins and the globals a privileged Zotero chrome window provides
GLOBALS = set("""Object Function Boolean Error EvalError RangeError ReferenceError SyntaxError TypeError URIError
  Number BigInt String Symbol Date RegExp Array Map Set WeakMap WeakSet ArrayBuffer Uint8Array JSON Math Promise Reflect Proxy Intl
  globalThis undefined NaN Infinity console fetch Request Response Headers Blob File FileReader DOMParser XMLSerializer
  Image Event CustomEvent MutationObserver ResizeObserver AbortController URL URLSearchParams TextEncoder TextDecoder
  structuredClone crypto performance navigator setTimeout clearTimeout setInterval clearInterval queueMicrotask
  requestAnimationFrame cancelAnimationFrame atob btoa encodeURIComponent decodeURIComponent parseInt parseFloat
  isNaN isFinite Zotero ZoteroPane Zotero_Tabs Services Components ChromeUtils""".split())


class Tok:
    __slots__ = ("t", "v", "line")

    def __init__(self, t, v, line):
        self.t, self.v, self.line = t, v, line

    def __repr__(self):
        return self.v


def tokenize(src):
    """Code tokens only: comments, strings, regex bodies and template text are dropped.
    Template interpolations keep their tokens; ${ and }$ stand apart from ordinary braces."""
    out, i, n, line, stack = [], 0, len(src), 1, []
    while i < n:
        c = src[i]
        if stack and stack[-1] == "`" and c != "`" and not src.startswith("${", i):
            # literal text, up to the closing backtick or the next interpolation
            j = i
            while j < n and src[j] != "`" and not src.startswith("${", j):
                j += 2 if src[j] == "\\" else 1
            line += src.count("\n", i, j)
            i = j
        elif c == "\n":
            line += 1
            i += 1
        elif c.isspace():
            i += 1
        elif src.startswith("//", i):
            j = src.find("\n", i)
            i = n if j < 0 else j
        elif src.startswith("/*", i):
            j = src.find("*/", i + 2)
            j = n - 2 if j < 0 else j
            line += src.count("\n", i, j)
            i = j + 2
        elif c in "'\"":
            j = i + 1
            while j < n and src[j] != c:
                j += 2 if src[j] == "\\" else 1
            line += src.count("\n", i, j)
            out.append(Tok("str", src[i:j + 1], line))    # kept with its quotes, so it equals no operator
            i = j + 1
        elif c == "`":
            if stack and stack[-1] == "`":      # inside a literal: this backtick closes it
                stack.pop()
            else:
                stack.append("`")
            out.append(Tok("punct", "`", line))
            i += 1
        elif c == "$" and src.startswith("${", i) and stack and stack[-1] == "`":
            stack.append("{")
            out.append(Tok("punct", "${", line))
            i += 2
        elif c == "}" and stack and stack[-1] == "{":
            stack.pop()
            out.append(Tok("punct", "}$", line))
            i += 1
        elif c.isdigit() or (c == "." and i + 1 < n and src[i + 1].isdigit()):
            m = NUMBER.match(src, i)
            out.append(Tok("num", m.group(), line))
            i = m.end()
        elif c.isalpha() or c in "_$":
            m = NAME.match(src, i)
            out.append(Tok("id", m.group(), line))
            i = m.end()
        elif c == "#":                          # private field: not a name lookup
            i += 1 + len(NAME.match(src, i + 1).group())
        elif c == "/" and (not out or out[-1].v in REGEX_BEFORE):
            j, cls = i + 1, False
            while j < n and (src[j] != "/" or cls):
                if src[j] == "\\":
                    j += 1
                elif src[j] == "[":
                    cls = True
                elif src[j] == "]":
                    cls = False
                j += 1
            line += src.count("\n", i, j)
            i = j + 1 + len(re.match(r"[a-z]*", src[j + 1:]).group())
        else:
            for op in OPERATORS:
                if src.startswith(op, i):
                    out.append(Tok("punct", op, line))
                    i += len(op)
                    break
            else:
                out.append(Tok("punct", c, line))
                i += 1
    return out


def close_of(toks, i):
    """Index of the bracket closing the one at i."""
    d = 0
    for k in range(i, len(toks)):
        if toks[k].v in OPEN:
            d += 1
        elif toks[k].v in CLOSE:
            d -= 1
            if d == 0:
                return k
    return len(toks) - 1


def open_of(toks, i):
    """Index of the bracket opened for the closing one at i."""
    d = 0
    for k in range(i, -1, -1):
        if toks[k].v in CLOSE:
            d += 1
        elif toks[k].v in OPEN:
            d -= 1
            if d == 0:
                return k
    return i


def split_commas(ts):
    """Token groups between commas that sit outside every bracket."""
    out, d, cur = [], 0, []
    for t in ts:
        if t.v in OPEN:
            d += 1
        if t.v in CLOSE:
            d -= 1
        if t.v == "," and d == 0:
            out.append(cur)
            cur = []
        else:
            cur.append(t)
    out.append(cur)
    return out


def pattern_names(ts):
    """Names bound by one binding element: a, a = 1, a: b, {…}, […], ...a."""
    if not ts:
        return []
    d = 0
    for k, t in enumerate(ts):
        if t.v in OPEN:
            d += 1
        elif t.v in CLOSE:
            d -= 1
        elif d == 0 and t.v == ":":            # key: target, also [computed]: target
            return pattern_names(ts[k + 1:])
        elif d == 0 and t.v == "=":
            return pattern_names(ts[:k])
    if ts[0].v in "{[":
        return [n for el in split_commas(ts[1:close_of(ts, 0)]) for n in pattern_names(el)]
    if ts[0].v == "...":
        return pattern_names(ts[1:])
    return [t.v for t in ts if t.t == "id" and t.v not in KEYWORDS]


def param_names(toks, open_i):
    """Names bound by a parameter list or catch clause whose opening bracket is at open_i."""
    return [n for el in split_commas(toks[open_i + 1:close_of(toks, open_i)]) for n in pattern_names(el)]


def iife_ranges(toks):
    """Body braces of every function that is called immediately: the bundle's module pattern.
    Each module is one top-level IIFE, so names declared inside belong to that module alone."""
    ranges = []
    for j, t in enumerate(toks):
        if t.v != ")" or j + 1 >= len(toks) or toks[j + 1].v not in ("(", "?.("):
            continue
        i = open_of(toks, j)
        k = i + 1
        if toks[k].v == "async":
            k += 1
        if toks[k].v in ("(", "function"):
            while k < j and toks[k].v != "{":      # arrow body or function body
                k += 1
            if k < j and close_of(toks, k) + 1 == j:
                ranges.append((k, close_of(toks, k)))
    return sorted(set(ranges))


def declared_names(toks, chain):
    """name → the scope chains (nested IIFE indexes, outermost first) that declare it."""
    names = {}

    def declare(n, at):
        names.setdefault(n, set()).add(at)

    def take(target, at):
        for el in split_commas(target):
            for n in pattern_names(el):
                declare(n, at)

    for i, t in enumerate(toks):
        if t.v == "=>":
            if i and toks[i - 1].v == ")":
                for n in param_names(toks, open_of(toks, i - 1)):
                    declare(n, chain(i))
            elif i and toks[i - 1].t == "id":
                declare(toks[i - 1].v, chain(i))
            continue
        if t.t != "id":
            continue
        v = t.v
        nxt = toks[i + 1].v if i + 1 < len(toks) else ""
        if v in ("function", "class"):
            if i + 1 < len(toks) and toks[i + 1].t == "id":
                declare(nxt, chain(i))
            if v == "function" and toks[i + 2].v == "(":
                for n in param_names(toks, i + 2):
                    declare(n, chain(i))
        elif v in ("const", "let", "var"):
            # declarator targets up to "=", then the initializer, then the next declarator after a comma
            k, d, target, collecting = i + 1, 0, [], True
            while k < len(toks):
                w = toks[k].v
                if w in OPEN:
                    d += 1
                elif w in CLOSE:
                    if d == 0:
                        break
                    d -= 1
                elif d == 0:
                    if w in (";", "of", "in"):
                        break
                    if w == "=" and collecting:
                        take(target, chain(i))
                        target, collecting = [], False
                    elif w == ",":
                        if collecting:
                            take(target, chain(i))
                        target, collecting = [], True
                        k += 1
                        continue
                if collecting:
                    target.append(toks[k])
                k += 1
            if collecting:
                take(target, chain(i))
        elif v == "catch" and nxt == "(":
            for n in param_names(toks, i + 1):
                declare(n, chain(i))
        # method, getter, setter or generator: name ( params ) {
        elif v not in KEYWORDS and i and nxt == "(" and toks[i - 1].v in METHOD_BEFORE:
            if toks[close_of(toks, i + 1) + 1].v == "{":
                for n in param_names(toks, i + 1):
                    declare(n, chain(i))
    return names


def undeclared(src):
    toks = tokenize(src)
    ranges = iife_ranges(toks)
    chain = lambda i: tuple(k for k, (b, c) in enumerate(ranges) if b < i < c)
    declared = declared_names(toks, chain)
    bad = {}
    for i, t in enumerate(toks):
        if t.t != "id" or t.v in KEYWORDS or t.v in GLOBALS:
            continue
        # visible when declared at top level, or in one of the IIFEs this reference sits in
        at = chain(i)
        if any(at[:len(d)] == d for d in declared.get(t.v, ())):
            continue
        prev = toks[i - 1].v if i else ""
        nxt = toks[i + 1].v if i + 1 < len(toks) else ""
        if prev in (".", "?.", "function", "class"):                        # property access, declaration name
            continue
        if nxt == ":" and prev in ("{", ","):                                # object literal key
            continue
        if nxt == "(" and prev in METHOD_BEFORE:                             # method name
            continue
        if t.v in ("get", "set") and toks[i + 2].v == "(":                   # accessor name follows
            continue
        bad.setdefault(t.v, t.line)
    return bad


def object_keys(ts):
    """Keys of one object literal given as the tokens between its braces; None when a key cannot be read."""
    keys = set()
    for el in split_commas(ts):
        if not el:
            continue
        first = el[0]
        if first.t == "id" or first.t == "str":     # key: value, shorthand, a method, or "key": value
            keys.add(first.v.strip("\"'"))
        elif first.v in ("get", "set", "async") and len(el) > 1 and el[1].t == "id":
            keys.add(el[1].v)
        else:
            return None                              # computed, spread or string key
    return keys


def module_exports(toks):
    """Module name → the keys of the object its top-level IIFE returns; absent when that is not one literal."""
    exports = {}
    for i, t in enumerate(toks):
        if t.t != "id" or i == 0 or toks[i - 1].v not in ("const", "let", "var") or toks[i + 1].v != "=":
            continue
        name = t.v
        if toks[i + 2].v != "(":
            continue
        end = close_of(toks, i + 2)                   # the wrapper parentheses of the IIFE
        b = next((k for k in range(i + 3, end) if toks[k].v == "{" and close_of(toks, k) + 1 == end), None)
        if b is None or end + 1 >= len(toks) or toks[end + 1].v not in ("(", "?.("):
            continue                                  # not a function body called immediately
        c = close_of(toks, b)
        keys, depth = None, 0
        for k in range(b + 1, c):
            v = toks[k].v
            if v in OPEN:
                depth += 1
            elif v in CLOSE:
                depth -= 1
            elif depth == 0 and v == "return" and toks[k + 1].v == "{":   # the last plain return wins
                keys = object_keys(toks[k + 2:close_of(toks, k + 1)])
        if keys:
            exports[name] = keys
    return exports


def unknown_properties(toks):
    """Module.key where the module's returned object has no such key."""
    exports = module_exports(toks)
    bad = {}
    for i, t in enumerate(toks):
        key = toks[i + 2] if i + 2 < len(toks) else None
        if t.v not in exports or toks[i + 1].v != "." or (i and toks[i - 1].v in (".", "?.")):
            continue
        if key and key.t == "id" and key.v not in exports[t.v]:
            bad.setdefault(f"{t.v}.{key.v}", t.line)
    return bad


def problems(src):
    """(line, message) for every undeclared name and every property a module does not export."""
    toks = tokenize(src)
    out = [(line, f"{name} is never declared") for name, line in undeclared(src).items()]
    out += [(line, f"{name} is not returned by {name.split('.')[0]}") for name, line in unknown_properties(toks).items()]
    return sorted(out)


SELFTEST = r'''
const a=1,{b,c:d,[e]=f}=[g],h=`x${a+b}y ${`in ${c}`}`;
function k(l,{m:n=1,[o]:p},...q){for(const r of l){let s=/a\/b[/]/gi,t=3/4;try{}catch({message}){}return (u,v=w)=>u?v:x.y?.z:k(l)}
class A{#f=1;static async run(s){return s/2}get b(){return this.#f}}
label: for(let i=0,j=a.length;i<j;i++){if(i)continue label}
const fn=(a)=>({key:a,method(){return a}}), cls=class extends A {};
obj = { key: a, "s": b, [c]: d, async *gen(){yield 1} };
x?.5; y ??= z; after(`t${a}`);
// comment with undeclaredName1 /* and undeclaredName2 */
const str="undeclaredName3", rx=/undeclaredName4/, tp=`text undeclaredName5`;
const TOP=1;
const A2=(()=>{const X="x",Y=(()=>{return X+TOP})();return {run:()=>Y,seen:()=>X}})();
const B=(async()=>{const Z=2;return X+Z+(function(){return TOP+Z})()})();
const M=(()=>{const inner=1;return {run:()=>inner,for:2,"str":3}})();
const N=(()=>{return {...M,extra:1}})();
const O=(()=>{return function(){return inner}})();
const use=[M.run,M.for,M.str,N.anything,O.anything,X.Y];
const bad=[M.missing,M.button];
'''


def selftest():
    """The checker must report exactly the names and members these samples leave undefined."""
    names = undeclared(SELFTEST)
    assert names == {"f": 2, "g": 2, "c": 2, "o": 3, "x": 3, "w": 3, "label": 5, "obj": 7, "y": 8, "z": 8, "X": 13, "inner": 16}, names
    members = unknown_properties(tokenize(SELFTEST))
    assert members == {"M.missing": 18, "M.button": 18}, members
    # a call to a helper that does not exist, the bug that once blanked the workbench
    assert set(undeclared('const b=1; function f(x){return openWorkbench(x)+b}')) == {"openWorkbench"}
    print("PASS undef self-test: names, module scope, returned members")


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "--selftest":
        selftest()
        sys.exit(0)
    here = Path(__file__).resolve().parent
    version = json.loads((here.parent / "src/manifest.json").read_text(encoding="utf8"))["version"]
    with ZipFile(here.parent / f"dist/ScholarRill-{version}.xpi") as z:
        code = z.read("bootstrap.js").decode("utf8")
    bad = problems(code)
    for line, message in bad:
        print(f"bootstrap.js:{line}  {message}")
    print("PASS every identifier is declared and every module member exists" if not bad else f"FAIL {len(bad)} problem(s)")
    sys.exit(1 if bad else 0)
