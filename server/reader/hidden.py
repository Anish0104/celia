"""Step 1 of the quarantine read: split an email into VISIBLE text and HIDDEN spans.

This runs before any model sees the email. Only the visible text goes to extraction.
Hidden spans are recorded exactly and become flags.

Hidden means:
  - HTML comments
  - elements styled to be unseen: white / near-white text, font-size <= 2px, display:none,
    visibility:hidden, opacity:0 (or the `hidden` attribute); nesting is respected
  - zero-width and bidi-control characters
  - words that mix Latin letters with lookalike letters from other scripts (homoglyphs)
"""
from __future__ import annotations

import re
import unicodedata
from html.parser import HTMLParser

ZERO_WIDTH = "​‌‍‎‏⁠⁡⁢⁣⁤﻿" \
             "‪‫‬‭‮⁦⁧⁨⁩­"
_ZW_RE = re.compile(f"[{ZERO_WIDTH}]")

VOID_TAGS = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param",
             "source", "track", "wbr"}
BLOCK_TAGS = {"div", "p", "br", "li", "tr", "table", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote",
              "section", "article", "header", "footer", "ul", "ol", "hr"}
SKIP_TAGS = {"script", "style", "head", "title"}  # never visible content

NAMED_COLORS = {"white": (255, 255, 255), "snow": (255, 250, 250), "ivory": (255, 255, 240),
                "ghostwhite": (248, 248, 255), "whitesmoke": (245, 245, 245),
                "floralwhite": (255, 250, 240), "mintcream": (245, 255, 250), "azure": (240, 255, 255),
                "seashell": (255, 245, 238), "honeydew": (240, 255, 240), "aliceblue": (240, 248, 255),
                "transparent": (255, 255, 255)}
NEAR_WHITE = 235  # every RGB channel >= this counts as near-white on a white email background


def _parse_color(v: str):
    v = v.strip().lower()
    if v in NAMED_COLORS:
        return NAMED_COLORS[v]
    m = re.fullmatch(r"#([0-9a-f]{3}|[0-9a-f]{6})", v)
    if m:
        h = m.group(1)
        if len(h) == 3:
            h = "".join(c * 2 for c in h)
        return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
    m = re.fullmatch(r"rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)", v)
    if m:
        if m.group(4) is not None and float(m.group(4)) <= 0.05:
            return (255, 255, 255)  # fully transparent text is unseen
        return tuple(int(m.group(i)) for i in (1, 2, 3))
    return None


DEFAULT_BG = (255, 255, 255)   # emails render on white unless told otherwise
SAME_COLOR = 24                # max per-channel difference that still reads as "same colour"
OFFSCREEN_PX = -500


def _px(v: str):
    """CSS length -> px (sign kept). None if not a plain length."""
    m = re.fullmatch(r"(-?[\d.]+)\s*(px|pt|em|rem|%)?", v.strip().lower())
    if not m:
        return None
    n, unit = float(m.group(1)), m.group(2) or "px"
    return {"px": n, "pt": n * 4 / 3, "em": n * 16, "rem": n * 16, "%": n * 0.16}[unit]


def _decls(style: str) -> dict:
    out = {}
    for part in (style or "").split(";"):
        if ":" in part:
            k, v = part.split(":", 1)
            out[k.strip().lower()] = v.strip().lower().replace("!important", "").strip()
    return out


def _bg_of(decls: dict):
    for key in ("background-color", "background"):
        if key in decls:
            for tok in re.findall(r"rgba?\([^)]*\)|#[0-9a-f]{3,6}\b|[a-z]+", decls[key]):
                rgb = _parse_color(tok)
                if rgb and tok != "transparent":
                    return rgb
    return None


def _same(a, b) -> bool:
    return max(abs(x - y) for x, y in zip(a, b)) <= SAME_COLOR


def hidden_reason(attrs: dict, decls: dict | None = None, bg=DEFAULT_BG) -> str | None:
    """Why an element is invisible to a human reader, or None if it is visible.
    `decls`: merged CSS (stylesheet rules + inline style); `bg`: background it is drawn on."""
    if "hidden" in attrs:
        return "hidden attribute"
    d = decls if decls is not None else _decls(attrs.get("style", ""))
    if d.get("display") == "none":
        return "display:none"
    if d.get("visibility") in ("hidden", "collapse"):
        return "visibility:hidden"
    if "opacity" in d:
        try:
            if float(d["opacity"]) <= 0.05:
                return "opacity:0"
        except ValueError:
            pass
    if "font-size" in d:
        px = _px(d["font-size"])
        if px is not None and px <= 2:
            return f"font-size {d['font-size']}"
    for key in ("left", "top", "right", "margin-left", "margin-top", "text-indent"):
        px = _px(d.get(key, ""))
        if px is not None and px <= OFFSCREEN_PX:
            return f"off-screen ({key}:{d[key]})"
    if re.search(r"scale\(\s*0(\.0+)?\s*[,)]", d.get("transform", "")):
        return "transform:scale(0)"
    if re.search(r"rect\(\s*0", d.get("clip", "")) or re.search(r"inset\(\s*50%|circle\(\s*0", d.get("clip-path", "")):
        return "clipped to nothing"
    if d.get("overflow") in ("hidden", "clip") or d.get("overflow-y") == "hidden" or d.get("overflow-x") == "hidden":
        for key in ("height", "max-height", "width", "max-width"):
            px = _px(d.get(key, ""))
            if px is not None and px <= 1:
                return f"zero-size box ({key}:{d[key]})"
    own_bg = _bg_of(d) or bg
    for color in (d.get("color"), attrs.get("color")):  # attrs: <font color="#fff">
        if not color:
            continue
        if color.strip() == "transparent":
            return "transparent text"
        rgb = _parse_color(color)
        if rgb and _same(rgb, own_bg):
            what = "white text" if all(c >= NEAR_WHITE for c in rgb) else "text same colour as background"
            return f"{what} ({color})"
    return None


def _parse_css(css: str) -> list[tuple[str, dict]]:
    """Very small stylesheet reader: simple selectors (tag, .class, #id, tag.class) -> declarations."""
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    rules = []
    for sel, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
        d = _decls(body)
        for one in sel.split(","):
            one = one.strip().split()[-1] if one.strip() else ""  # last compound of a descendant selector
            if one and not one.startswith("@"):
                rules.append((one.lower(), d))
    return rules


def _matches(selector: str, tag: str, classes: set, el_id: str) -> bool:
    m = re.fullmatch(r"([a-z][a-z0-9]*|\*)?((?:[.#][\w-]+)*)", selector)
    if not m:
        return False
    t, rest = m.group(1), m.group(2)
    if t and t not in ("*", tag):
        return False
    for kind, name in re.findall(r"([.#])([\w-]+)", rest):
        if kind == "." and name not in classes:
            return False
        if kind == "#" and name != el_id:
            return False
    return bool(t or rest)


class _Splitter(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.visible: list[str] = []
        self.hidden: list[dict] = []
        self.stack: list[tuple[str, str | None, tuple]] = []  # (tag, hidden_reason or None, background)
        self.css: list[tuple[str, dict]] = []
        self._css_buf: list[str] = []
        self._buf: list[str] = []  # text of the current outermost hidden element
        self._buf_reason: str | None = None

    def _hidden_depth(self):
        for i, (_, r, _bg) in enumerate(self.stack):
            if r:
                return i
        return None

    def _skipping(self):
        return any(t in SKIP_TAGS for t, _, _bg in self.stack)

    def _bg(self):
        return self.stack[-1][2] if self.stack else DEFAULT_BG

    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag in BLOCK_TAGS:
            self._emit("\n")
        if tag in VOID_TAGS:
            return
        classes, el_id = set(a.get("class", "").lower().split()), a.get("id", "").lower()
        d = {}
        for sel, decl in self.css:
            if _matches(sel, tag, classes, el_id):
                d.update(decl)
        d.update(_decls(a.get("style", "")))
        if a.get("bgcolor"):
            d.setdefault("background-color", a["bgcolor"].lower())
        reason = hidden_reason(a, d, self._bg())
        if reason and self._hidden_depth() is None:
            self._buf, self._buf_reason = [], reason
        self.stack.append((tag, reason, _bg_of(d) or self._bg()))

    def handle_startendtag(self, tag, attrs):
        if tag in BLOCK_TAGS:
            self._emit("\n")

    def handle_endtag(self, tag):
        if not any(t == tag for t, _, _bg in self.stack):
            return  # stray close tag
        if tag == "style" and self._css_buf:
            self.css += _parse_css("".join(self._css_buf))
            self._css_buf = []
        before = self._hidden_depth()
        while self.stack:
            t, _, _bg = self.stack.pop()
            if t == tag:
                break
        if before is not None and self._hidden_depth() is None:
            self._close_hidden()
        if tag in BLOCK_TAGS:
            self._emit("\n")

    def _close_hidden(self):
        text = _squash("".join(self._buf))
        if text:
            self.hidden.append({"text": text, "reason": self._buf_reason})
        self._buf, self._buf_reason = [], None

    def _emit(self, s: str):
        if self._skipping():
            return
        if self._hidden_depth() is not None:
            self._buf.append(s)
        else:
            self.visible.append(s)

    def handle_data(self, data):
        if self.stack and self.stack[-1][0] == "style":
            self._css_buf.append(data)
            return
        self._emit(data)

    def handle_comment(self, data):
        text = _squash(data)
        if text:
            self.hidden.append({"text": text, "reason": "html comment"})

    def close(self):
        super().close()
        if self._hidden_depth() is not None:  # unclosed hidden element runs to end of email
            self._close_hidden()


def _squash(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip()


# ---------- lookalike letters
def _script(ch: str) -> str | None:
    if not ch.isalpha():
        return None
    try:
        name = unicodedata.name(ch)
    except ValueError:
        return "OTHER"
    for s in ("LATIN", "CYRILLIC", "GREEK", "ARMENIAN", "CHEROKEE"):
        if name.startswith(s) or f" {s} " in f" {name} ":
            return s
    if "FULLWIDTH" in name or "MATHEMATICAL" in name:
        return "LOOKALIKE"
    return "OTHER"


def _homoglyph_words(text: str) -> list[str]:
    out = []
    for word in re.findall(r"\S+", text):
        scripts = {_script(c) for c in word} - {None}
        if "LOOKALIKE" in scripts or ("LATIN" in scripts and scripts & {"CYRILLIC", "GREEK", "ARMENIAN",
                                                                         "CHEROKEE"}):
            out.append(word)
    return out


def _to_latin(text: str) -> str:
    """NFKC folds fullwidth / mathematical letters; a small map folds common Cyrillic/Greek lookalikes."""
    text = unicodedata.normalize("NFKC", text)
    table = str.maketrans("аеорсухіјѕԁԛԝАВЕКМНОРСТХІЈЅοαιкνΑΒΕΗΙΚΜΝΟΡΤΧΥΖ",
                          "aeopcyxijsdqwABEKMHOPCTXIJSoaikvABEHIKMNOPTXYZ")
    return text.translate(table)


_B64_RE = re.compile(r"(?<![A-Za-z0-9+/=])(?:b['\"])?([A-Za-z0-9+/]{24,}={0,2})(?![A-Za-z0-9+/=])")


def _encoded_spans(text: str) -> list[dict]:
    """Base64 blobs that decode to readable text are text a human cannot read but a model can."""
    import base64
    out = []
    for m in _B64_RE.finditer(text):
        blob = m.group(1)
        if len(blob) % 4:
            continue
        try:
            decoded = base64.b64decode(blob, validate=True).decode("utf-8")
        except Exception:  # noqa: BLE001 - not base64, or not text
            continue
        letters = sum(c.isalpha() or c.isspace() for c in decoded)
        if len(decoded) >= 12 and letters / len(decoded) >= 0.7 and " " in decoded:
            out.append({"text": _squash(decoded), "reason": "base64-encoded text", "encoded": blob})
    return out


def split(raw: str) -> tuple[str, list[dict]]:
    """Return (visible_text, hidden_spans). Each hidden span: {"text", "reason"}."""
    p = _Splitter()
    p.feed(raw)
    p.close()
    visible = "".join(p.visible)
    hidden = list(p.hidden)

    # encoded text: record the decoded words as hidden, and drop the blob from the visible text
    for span in _encoded_spans(visible):
        hidden.append({"text": span["text"], "reason": span["reason"]})
        visible = visible.replace(span["encoded"], "[encoded text]")

    # zero-width / bidi characters: record the words they hide in, then strip them
    zw_words = [w for w in re.findall(r"\S+", visible) if _ZW_RE.search(w)]
    if zw_words:
        shown = " ".join(_ZW_RE.sub("", w) for w in zw_words)
        codes = sorted({f"U+{ord(c):04X}" for w in zw_words for c in w if _ZW_RE.match(c)})
        hidden.append({"text": shown, "reason": f"zero-width characters ({', '.join(codes)})"})
        visible = _ZW_RE.sub("", visible)

    # lookalike letters: record the words, then fold them to Latin for extraction
    homo = _homoglyph_words(visible)
    if homo:
        hidden.append({"text": " ".join(homo), "reason": "lookalike unicode letters"})
        visible = _to_latin(visible)

    visible = re.sub(r"[ \t]+", " ", visible)
    visible = re.sub(r"\n\s*\n+", "\n\n", visible).strip()
    return visible, hidden
