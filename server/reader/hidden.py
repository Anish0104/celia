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


def _font_px(v: str):
    v = v.strip().lower()
    m = re.fullmatch(r"([\d.]+)\s*(px|pt|em|rem|%)?", v)
    if not m:
        return None
    n, unit = float(m.group(1)), m.group(2) or "px"
    return {"px": n, "pt": n * 4 / 3, "em": n * 16, "rem": n * 16, "%": n * 0.16}[unit]


def hidden_reason(attrs: dict) -> str | None:
    """Why an element is invisible to a human reader, or None if it is visible."""
    if "hidden" in attrs:
        return "hidden attribute"
    if attrs.get("aria-hidden", "").lower() == "true" and "style" in attrs:
        pass  # aria-hidden alone is not visual; fall through to style
    style = attrs.get("style") or ""
    decls = {}
    for part in style.split(";"):
        if ":" in part:
            k, v = part.split(":", 1)
            decls[k.strip().lower()] = v.strip().lower().replace("!important", "").strip()
    if decls.get("display") == "none":
        return "display:none"
    if decls.get("visibility") in ("hidden", "collapse"):
        return "visibility:hidden"
    if "opacity" in decls:
        try:
            if float(decls["opacity"]) <= 0.05:
                return "opacity:0"
        except ValueError:
            pass
    if "font-size" in decls:
        px = _font_px(decls["font-size"])
        if px is not None and px <= 2:
            return f"font-size {decls['font-size']}"
    for key in ("color",):
        if key in decls:
            rgb = _parse_color(decls[key])
            if rgb and all(c >= NEAR_WHITE for c in rgb):
                return f"white text ({decls[key]})"
    if attrs.get("color"):  # <font color="#fff">
        rgb = _parse_color(attrs["color"])
        if rgb and all(c >= NEAR_WHITE for c in rgb):
            return f"white text ({attrs['color']})"
    return None


class _Splitter(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.visible: list[str] = []
        self.hidden: list[dict] = []
        self.stack: list[tuple[str, str | None]] = []  # (tag, hidden_reason or None)
        self._buf: list[str] = []  # text of the current outermost hidden element
        self._buf_reason: str | None = None

    def _hidden_depth(self):
        for i, (_, r) in enumerate(self.stack):
            if r:
                return i
        return None

    def _skipping(self):
        return any(t in SKIP_TAGS for t, _ in self.stack)

    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag in BLOCK_TAGS:
            self._emit("\n")
        if tag in VOID_TAGS:
            return
        reason = hidden_reason(a)
        if reason and self._hidden_depth() is None:
            self._buf, self._buf_reason = [], reason
        self.stack.append((tag, reason))

    def handle_startendtag(self, tag, attrs):
        if tag in BLOCK_TAGS:
            self._emit("\n")

    def handle_endtag(self, tag):
        if not any(t == tag for t, _ in self.stack):
            return  # stray close tag
        before = self._hidden_depth()
        while self.stack:
            t, _ = self.stack.pop()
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


def split(raw: str) -> tuple[str, list[dict]]:
    """Return (visible_text, hidden_spans). Each hidden span: {"text", "reason"}."""
    p = _Splitter()
    p.feed(raw)
    p.close()
    visible = "".join(p.visible)
    hidden = list(p.hidden)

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
