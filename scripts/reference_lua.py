"""Read only Lua literal tables/calls; never execute addon code or expressions."""
import re

TOKEN = re.compile(r'\s+|--\[\[.*?\]\]|--[^\n]*|"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'|-?\d+(?:\.\d+)?|[A-Za-z_][\w.:]*|[{}\[\]=(),;]', re.S)


def string(value):
    def escape(m):
        x = m[1]
        if x.isdigit(): return chr(int(x))
        return {'n': '\n', 'r': '\r', 't': '\t', '\\': '\\', '"': '"', "'": "'"}.get(x, x)
    return re.sub(r'\\([0-9]{1,3}|.)', escape, value[1:-1])


class Reader:
    def __init__(self, source):
        self.tokens = [m[0] for m in TOKEN.finditer(source) if not m[0].isspace() and not m[0].startswith('--')]
        self.i = 0

    def take(self, expected=None):
        value = self.tokens[self.i]; self.i += 1
        if expected is not None and value != expected: raise ValueError(f'Expected {expected}, got {value}')
        return value

    def value(self):
        t = self.take()
        if t == '{':
            out, implicit = {}, 1
            while self.tokens[self.i] != '}':
                if self.tokens[self.i] == '[':
                    self.take('['); key = self.value(); self.take(']'); self.take('='); value = self.value()
                elif self.i + 1 < len(self.tokens) and self.tokens[self.i + 1] == '=':
                    key = self.take(); self.take('='); value = self.value()
                else:
                    key, value = implicit, self.value(); implicit += 1
                if not isinstance(key, (int, float, str)): raise ValueError('Non-literal table key')
                if key in out: raise ValueError('Duplicate literal table key')
                out[key] = value
                if self.tokens[self.i] in (',', ';'): self.take()
                elif self.tokens[self.i] != '}': raise ValueError('Unsupported expression in table')
            self.take('}'); return out
        if t == 'function':
            # Skip executable callbacks as opaque excluded content; never evaluate them.
            depth = 1
            while depth:
                keyword = self.take()
                if keyword in ('function', 'if', 'for', 'while', 'repeat'): depth += 1
                elif keyword in ('end', 'until'): depth -= 1
            return {'excluded': 'executable_callback'}
        if t.startswith(('"', "'")): return string(t)
        if re.fullmatch(r'-?\d+(?:\.\d+)?', t): return float(t) if '.' in t else int(t)
        if t in ('true', 'false', 'nil'): return {'true': True, 'false': False, 'nil': None}[t]
        if self.i < len(self.tokens) and self.tokens[self.i] == '(':
            self.take('('); args = []
            while self.tokens[self.i] != ')':
                args.append(self.value())
                if self.tokens[self.i] == ',': self.take(',')
                elif self.tokens[self.i] != ')': raise ValueError('Unsupported call expression')
            self.take(')'); return {'call': t, 'args': args}
        return {'reference': t}


def call(source, name):
    m = re.search(re.escape(name) + r'\s*\(', source)
    return Reader(source[m.start():]).value()['args'] if m else None


def values(table):
    return [v for k, v in table.items() if isinstance(k, int)] if isinstance(table, dict) else []


def children(node):
    if not isinstance(node, dict): return []
    if 'call' in node:
        args = node['args']; table = args[1] if len(args) > 1 and isinstance(args[1], dict) else {}
        return values(table.get('g', table))
    return values(node.get('g', {}))


def walk(node, ancestors=()):
    if not isinstance(node, dict): return
    yield node, ancestors
    for child in children(node): yield from walk(child, ancestors + (node,))
