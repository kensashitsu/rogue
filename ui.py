# 画面表示・メッセージ
"""
ゲーム UI。描画と入力は term.py（curses 互換の VT 描画レイヤー）を curses として使う。
windows-curses は全角文字の幅を扱えず日本語表示が崩れるため使わない。

画面レイアウト（24×80 ターミナル）:
  Row  0      : メッセージ行
  Rows 1–22   : ダンジョンマップ
  Row  23     : ステータスバー

"""

from __future__ import annotations

import term as curses
import random
from typing import TYPE_CHECKING, Optional

from i18n import tr, name as tr_name, get_lang, set_lang, cause as tr_cause, ja_of, cfg_get, cfg_set, lang_as
from term import text_width, char_width
from constants import F_SEEN, CH_FLOOR, CH_DOOR, LAMPDIST, ISINVIS, ISKNOW, CH_FOOD, CH_GOLD, CH_AMULET, CH_WEAPON, CH_ARMOR
from items import get_knowledge

if TYPE_CHECKING:
    from dungeon import Dungeon
    from player import Player

# ---------------------------------------------------------------------------
# キーマッピング: 押下キー文字 → アクション名
# ---------------------------------------------------------------------------
KEY_MAP: dict[str, str] = {
    # 8方向移動 (vi キー / ローグライク標準)
    'h': 'move_w',    'j': 'move_s',    'k': 'move_n',    'l': 'move_e',
    'y': 'move_nw',   'u': 'move_ne',   'b': 'move_sw',   'n': 'move_se',
    # 走行（大文字 = 壁・ドア・モンスターに当たるまで走り続ける）
    'H': 'run_w',     'J': 'run_s',     'K': 'run_n',     'L': 'run_e',
    'Y': 'run_nw',    'U': 'run_ne',    'B': 'run_sw',    'N': 'run_se',
    # テンキー移動（NumLock ON 時: 数字文字として届く）
    # 注意: NumLock ON 時はテンキーと通常数字キーを区別できない（windows-curses の制限）
    '8': 'move_n',    '2': 'move_s',    '4': 'move_w',    '6': 'move_e',
    '7': 'move_nw',   '9': 'move_ne',   '1': 'move_sw',   '3': 'move_se',
    '5': 'rest',      # テンキー5 = 待機
    # 階段
    '>': 'descend',   '<': 'ascend',
    # アイテム操作
    'i': 'inventory', 'd': 'drop',      'e': 'eat',
    'r': 'read',      'q': 'quaff',
    # 装備（Rogue 5.4 準拠: w=wield w=wear W=wear T=takeoff）
    'w': 'wield',     'W': 'wear',      'T': 'takeoff',
    'P': 'put_on_ring',                 'R': 'remove_ring',
    # 戦闘・投擲・杖
    't': 'throw',     'z': 'zap',       'f': 'fight',
    # 探索・情報
    '^': 'check_trap', '/': 'identify', 's': 'search',
    '.': 'rest',      '@': 'show_status', '?': 'help',
    'D': 'discoveries',   # これまでに正体が分かった品（5.4 discovered）
    'Z': 'rest_well', # 回復するまで休む（状態異常が治り HP が満タンになるまで）
    # システム
    'Q': 'quit',      'S': 'save',
    'o': 'language',  # 表示言語（英語 / 日本語）の切り替え
    '\x10': 'repeat_msg',    # Ctrl-P: 直前のメッセージを再表示
    '\x12': 'redraw',        # Ctrl-R: 画面再描画
    '\x07': 'godmode',       # Ctrl-G: デバッグ無敵モード切替
}


# 矢印などの特殊キーのコード。文字コードと重なるので、名前入力では文字として扱わない
_SPECIAL_KEY_CODES = {
    curses.KEY_DOWN, curses.KEY_UP, curses.KEY_LEFT, curses.KEY_RIGHT, curses.KEY_HOME,
    curses.KEY_BACKSPACE, curses.KEY_F1, curses.KEY_NPAGE, curses.KEY_PPAGE, curses.KEY_END,
    curses.KEY_B2, curses.KEY_RESIZE,
}


def _build_int_key_map() -> dict[int, str]:
    """
    整数キーコード（矢印キー・テンキー NumLock OFF 時）→ アクション名。
    curses 定数が存在しない環境でも安全に動作する。
    """
    m: dict[int, str] = {}
    # 矢印キー（NumLock ON/OFF 問わず常に有効）
    m[curses.KEY_UP]    = 'move_n'
    m[curses.KEY_DOWN]  = 'move_s'
    m[curses.KEY_LEFT]  = 'move_w'
    m[curses.KEY_RIGHT] = 'move_e'
    # テンキー NumLock OFF 時の斜め・中央キー
    # KEY_HOME=7, KEY_PPAGE=9, KEY_END=1, KEY_NPAGE=3, KEY_B2=5 に相当
    for attr, action in (
        ('KEY_HOME',  'move_nw'),   # Numpad 7 (Home)
        ('KEY_PPAGE', 'move_ne'),   # Numpad 9 (Page Up)
        ('KEY_END',   'move_sw'),   # Numpad 1 (End)
        ('KEY_NPAGE', 'move_se'),   # Numpad 3 (Page Down)
        ('KEY_B2',    'rest'),      # Numpad 5 (中央)
        ('KEY_F1',    'help'),      # F1 = ヘルプ（日本語キーボードで ? が入力できない場合の代替）
    ):
        code = getattr(curses, attr, None)
        if code is not None:
            m[code] = action
    return m


# 整数キーコード → アクション名（モジュール読み込み時に構築）
_INT_KEY_MAP: dict[int, str] = _build_int_key_map()

# prompt_direction 用: 整数キーコード → (dy, dx)
_INT_DIR_MAP: dict[int, tuple[int, int]] = {
    curses.KEY_UP:    (-1,  0),
    curses.KEY_DOWN:  ( 1,  0),
    curses.KEY_LEFT:  ( 0, -1),
    curses.KEY_RIGHT: ( 0,  1),
}
# テンキー NumLock OFF 斜め
for _attr, _delta in (
    ('KEY_HOME',  (-1, -1)),
    ('KEY_PPAGE', (-1,  1)),
    ('KEY_END',   ( 1, -1)),
    ('KEY_NPAGE', ( 1,  1)),
    ('KEY_B2',    ( 0,  0)),   # 5 = 待機 → (0,0) でキャンセル扱い
):
    _code = getattr(curses, _attr, None)
    if _code is not None:
        _INT_DIR_MAP[_code] = _delta

# 移動アクション → (dy, dx) デルタ
MOVE_DELTAS: dict[str, tuple[int, int]] = {
    'move_n':  (-1,  0), 'move_s':  ( 1,  0),
    'move_e':  ( 0,  1), 'move_w':  ( 0, -1),
    'move_ne': (-1,  1), 'move_nw': (-1, -1),
    'move_se': ( 1,  1), 'move_sw': ( 1, -1),
    'run_n':   (-1,  0), 'run_s':   ( 1,  0),
    'run_e':   ( 0,  1), 'run_w':   ( 0, -1),
    'run_ne':  (-1,  1), 'run_nw':  (-1, -1),
    'run_se':  ( 1,  1), 'run_sw':  ( 1, -1),
}

# 走行アクションかどうかを判定するセット
RUN_ACTIONS: frozenset[str] = frozenset(
    a for a in MOVE_DELTAS if a.startswith('run_')
)

# ---------------------------------------------------------------------------
# カラーペア番号（curses.init_pair で初期化）
# ---------------------------------------------------------------------------
_CP_DEFAULT = 1    # 通常テキスト（白）
_CP_PLAYER  = 2    # プレイヤー '@'（黄・太字）
_CP_MONSTER = 3    # モンスター（赤）
_CP_ITEM    = 4    # アイテム全般（緑）
_CP_GOLD    = 5    # 金 '*'（黄）
_CP_STAIRS  = 6    # 階段 '%'（シアン）
_CP_SEEN    = 7    # 既訪問・不可視タイル（薄い白）
_CP_MESSAGE = 8    # メッセージ（白）
_CP_STATUS  = 9    # ステータスバー（黒地に白）
_CP_PASSAGE = 10   # 通路 '#'（白・薄い）

# タイル文字 → カラーペア番号
_TILE_CP: dict[str, int] = {
    '*': _CP_GOLD,
    '%': _CP_STAIRS,
    '#': _CP_PASSAGE,
    '!': _CP_ITEM,
    '?': _CP_ITEM,
    ':': _CP_ITEM,
    ')': _CP_ITEM,
    ']': _CP_ITEM,
    '=': _CP_ITEM,
    '/': _CP_ITEM,
    ',': _CP_ITEM,
    '$': _CP_ITEM,
}

# ---------------------------------------------------------------------------
# シンボル説明テーブル ('/' コマンド用)
# ---------------------------------------------------------------------------
_SYMBOL_DESC: dict[str, str] = {
    '@': "The hero (you)",
    '#': "A passage",
    '.': "The floor of a room",
    '+': "A door",
    '-': "A horizontal wall",
    '|': "A vertical wall",
    '%': "A staircase",
    '*': "Some gold",
    '!': "A potion",
    '?': "A scroll",
    ':': "Some food",
    ')': "A weapon",
    ']': "Armor",
    '=': "A ring",
    '/': "A wand or staff",
    ',': "The Amulet of Yendor",
    '^': "A trap",
}

# ---------------------------------------------------------------------------
# ヘルプテキスト
# ---------------------------------------------------------------------------
_HELP_LINES = [
    " Rogue – Command Reference",
    " " + "─" * 38,
    "  h/j/k/l/y/u/b/n  Move (vi keys)",
    "  H/J/K/L/Y/U/B/N  Run in direction",
    "  Arrows / Numpad   Move (8 dirs; 5=rest)",
    "  >  Descend stairs   <  Ascend stairs",
    "  i  Inventory        d  Drop item",
    "  e  Eat food         r  Read scroll",
    "  q  Quaff potion     w  Wield weapon",
    "  W  Wear armor       T  Take off armor",
    "  P  Put on ring      R  Remove ring",
    "  t  Throw item       z  Zap wand/staff",
    "  f  Fight monster    s  Search",
    "  .  Rest one turn    @  Show status",
    "  D  Discoveries",
    "  ?/F1  This help      ^  Check for traps",
    "  /  Identify symbol Z  Rest until healed",
    "  S  Save & quit      Q  Quit (no save)",
    "  Ctrl-P  Repeat last message",
    "  Ctrl-R  Redraw screen",
    "  o  Language (English / Japanese)",
    " " + "─" * 38,
    "  Press any key to continue...",
]


# タイトルのロゴ
_TITLE_BANNER = [
    "  ██████╗  ██████╗  ██████╗ ██╗   ██╗███████╗",
    "  ██╔══██╗██╔═══██╗██╔════╝ ██║   ██║██╔════╝",
    "  ██████╔╝██║   ██║██║  ███╗██║   ██║█████╗  ",
    "  ██╔══██╗██║   ██║██║   ██║██║   ██║██╔══╝  ",
    "  ██║  ██║╚██████╔╝╚██████╔╝╚██████╔╝███████╗",
    "  ╚═╝  ╚═╝ ╚═════╝  ╚═════╝  ╚═════╝ ╚══════╝",
]


# 3D 版のタイトルでロゴの右に添える「3D」（ロゴと同じ書体）
_TITLE_3D = [
    "██████╗ ██████╗ ",
    "╚════██╗██╔══██╗",
    " █████╔╝██║  ██║",
    " ╚═══██╗██║  ██║",
    "██████╔╝██████╔╝",
    "╚═════╝ ╚═════╝ ",
]


def _fit(s: str, width: int = 79) -> str:
    """見た目の幅（全角 = 2）で width に切り詰め、足りなければ空白で埋める。"""
    out, w = [], 0
    for c in s:
        cw = char_width(c)
        if w + cw > width:
            break
        out.append(c)
        w += cw
    return "".join(out) + " " * (width - w)


# ===========================================================================
# UI クラス
# ===========================================================================

# 名前入力画面の Tab の案内（いまの言語 → 次の言語）。英語＋日本語はブラウザ版だけ（端末は 1 行に併記する余裕がない）
_LANG_HINT = {   # いまの言語を先に書き、Tab で次に何になるかを添える
    'en':   "  Language: English     Tab: 日本語",
    'ja':   "  言語: 日本語     Tab: English + 日本語",
    'enja': "  Language: English + 日本語     Tab: English",
}


def _next_lang(lang: str) -> str:
    if lang == 'en':
        return 'ja'
    if lang == 'ja' and curses.is_web():
        return 'enja'
    return 'en'


class UI:
    """
    curses ベースのゲーム UI。

    使用例::
        with UI() as ui:
            ui.draw_all(dungeon, player)
            action, key = ui.get_command()
    """

    MSG_ROW    = 0     # メッセージ行
    MAP_TOP    = 1     # マップ開始行
    MAP_BOT    = 22    # マップ終了行
    STATUS_ROW = 23    # ステータスバー行

    _EVENT_LOG_LIMIT = 100

    def __init__(self) -> None:
        self.stdscr: Optional[curses.window] = None
        self._msgs:        list = []         # 表示待ちメッセージキュー（文字列と、間に挟んだ演出 ('effect', 種類, data)）
        self._last_msg:    str       = ""    # 直前に表示したメッセージ
        self._has_color:   bool      = False
        self._cleaned_up:  bool      = False
        self._event_log:   list[str] = []    # ゲームオーバーログ用メッセージ履歴

    # =========================================================================
    # 初期化 / クリーンアップ
    # =========================================================================

    def init(self) -> None:
        """curses を初期化する。ターミナルが 80×24 未満の場合は RuntimeError を送出する。"""
        self.stdscr = curses.initscr()
        rows, cols = self.stdscr.getmaxyx()
        if rows < 24 or cols < 80:
            curses.endwin()
            raise RuntimeError(tr(
                "Terminal too small: {cols}\xd7{rows}.  Rogue requires at least 80\xd724 characters.",
                cols=cols, rows=rows,
            ))
        curses.noecho()
        curses.cbreak()
        try:
            curses.curs_set(0)
        except curses.error:
            pass
        self.stdscr.keypad(True)
        self.stdscr.timeout(-1)   # blocking getch

        self._has_color = curses.has_colors()
        if self._has_color:
            curses.start_color()
            curses.use_default_colors()
            curses.init_pair(_CP_DEFAULT, curses.COLOR_WHITE,   -1)
            curses.init_pair(_CP_PLAYER,  curses.COLOR_YELLOW,  -1)
            curses.init_pair(_CP_MONSTER, curses.COLOR_RED,     -1)
            curses.init_pair(_CP_ITEM,    curses.COLOR_GREEN,   -1)
            curses.init_pair(_CP_GOLD,    curses.COLOR_YELLOW,  -1)
            curses.init_pair(_CP_STAIRS,  curses.COLOR_CYAN,    -1)
            curses.init_pair(_CP_SEEN,    curses.COLOR_WHITE,   -1)
            curses.init_pair(_CP_MESSAGE, curses.COLOR_WHITE,   -1)
            curses.init_pair(_CP_STATUS,  curses.COLOR_BLACK,   curses.COLOR_WHITE)
            curses.init_pair(_CP_PASSAGE, curses.COLOR_WHITE,   -1)

    def cleanup(self) -> None:
        """ターミナルを復元する（二重呼び出し安全）。"""
        if self._cleaned_up:
            return
        self._cleaned_up = True
        try:
            if self.stdscr:
                self.stdscr.keypad(False)
            curses.nocbreak()
            curses.echo()
            try:
                curses.curs_set(1)
            except curses.error:
                pass
            curses.endwin()
        except curses.error:
            pass

    def __enter__(self) -> "UI":
        self.init()
        return self

    def __exit__(self, *_) -> None:
        self.cleanup()

    def _cp(self, n: int) -> int:
        """カラーペア属性値を返す。色なしの場合は 0。"""
        return curses.color_pair(n) if self._has_color else 0

    # =========================================================================
    # メッセージシステム
    # =========================================================================

    def add_message(self, msg: str) -> None:
        """メッセージをキューに積む。"""
        if msg:
            self._msgs.append(msg)
            self._event_log.append(msg)
            if len(self._event_log) > self._EVENT_LOG_LIMIT:
                self._event_log.pop(0)

    def get_event_log(self) -> list[str]:
        """直近 _EVENT_LOG_LIMIT 件のメッセージ履歴を返す。"""
        return list(self._event_log)

    def add_messages(self, msgs: list[str]) -> None:
        for m in msgs:
            self.add_message(m)

    def queue_effect(self, kind: str, **data) -> None:
        """演出をメッセージの列に挟む。それより前のメッセージを読み進めてから出る（3D 版の敵の攻撃など）。"""
        self._msgs.append(('effect', kind, data))

    async def flush_messages(self) -> None:
        """
        キューのメッセージを全件表示する。
        複数ある場合は '--More--' をメッセージ末尾に付加してキー待ちする。
        間に挟んだ演出は、その順番が来たときに知らせる。
        """
        while self._msgs:
            msg = self._msgs.pop(0)
            if isinstance(msg, tuple):
                self.effect(msg[1], **msg[2])
                continue
            self._last_msg = msg
            self._send_ja(msg)
            if any(isinstance(m, str) for m in self._msgs):
                self._raw_message(self._with_more(msg))
                if self.stdscr:
                    await self._wait_advance()
            else:
                self._raw_message(msg)

    def _raw_message(self, msg: str) -> None:
        """メッセージ行に直接書き込む（フラッシュなし）。"""
        if self.stdscr is None:
            return
        # 英語＋日本語: 問いかけ（保存して終了しますか？ など）や前の文も、日本語訳を知らせる。続きの印（--More--）は外して引く
        self._send_ja(msg.split("  " + tr("--More--"))[0].strip())
        attr = self._cp(_CP_MESSAGE)
        try:
            self.stdscr.move(self.MSG_ROW, 0)
            self.stdscr.clrtoeol()
            self.stdscr.addstr(self.MSG_ROW, 0, _fit(msg).rstrip(), attr)
        except curses.error:
            pass
        self.stdscr.refresh()

    @staticmethod
    def _with_more(msg: str) -> str:
        """メッセージ末尾に --More-- を付ける。長すぎる場合は本文を削って必ず見えるようにする。"""
        more = "  " + tr("--More--")
        return _fit(msg, 79 - text_width(more)).rstrip() + more

    def clear_message(self) -> None:
        """メッセージ行を消去する。"""
        if self.stdscr is None:
            return
        try:
            self.stdscr.move(self.MSG_ROW, 0)
            self.stdscr.clrtoeol()
        except curses.error:
            pass

    _JA_MAX_COL = 54   # 一覧の行に日本語を添えるのは、ここまでに収まるときだけ（長いとスマホで字が小さくなる）

    def _add_ja(self, row: int, col: int, en: str) -> None:
        """英語＋日本語のとき、英語の語句の後ろに日本語を灰色で添える（持ち物の一覧など）"""
        if get_lang() != 'enja':
            return
        ja = ja_of(en.strip())
        if not ja or ja == en.strip():
            return
        if col + 2 + text_width(ja) > self._JA_MAX_COL:
            return
        try:
            self.stdscr.addstr(row, col + 2, ja, self._cp(_CP_SEEN) | curses.A_DIM | curses.A_SMALL)
        except curses.error:
            pass

    def _ja_below(self, col: int, en: str, below_col: int) -> str | None:
        """英語＋日本語のとき、一覧の次の行（below_col から）に添える日本語。
        英語の後ろに添えると行が長くなり、スマホで画面に収めるために字が小さくなるので、いつも次の行に置く（2026-11-04）"""
        if get_lang() != 'enja':
            return None
        ja = ja_of(en.strip())
        if not ja or ja == en.strip():
            return None
        return ja if below_col + text_width(ja) <= self._JA_MAX_COL + 4 else None   # 長い 4 音節の巻物（まれ）も省かない

    async def _lines_ja(self, lines: list[str], attr: int = 0, wait=None) -> bool:
        """英語＋日本語のとき、行ごとに日本語訳を下に添えて表示する（訳のない行・空行は 1 行だけ）。
        23 行に入らなければページを分けて、ページごとにキーを待つ。最後のページの待ちは呼び出し側。英語＋日本語でなければ False"""
        if get_lang() != 'enja':
            return False
        wait = wait or self._wait_advance
        row = 0
        self.stdscr.clear()
        for i, line in enumerate(lines):
            ja = ja_of(line) or ja_of(line.strip())
            ja = ja if ja and ja.strip() != line.strip() else None
            need = 2 if ja else 1
            if row + need > 22 and any(l.strip() for l in lines[i:]):   # 次のページへ
                try:
                    self.stdscr.addstr(23, 0, tr(" Press any key..."), curses.A_DIM)
                except curses.error:
                    pass
                self.stdscr.refresh()
                await wait()
                self.stdscr.clear()
                row = 0
            if not line.strip() and row == 0:
                continue
            try:
                self.stdscr.addstr(row, 0, _fit(line).rstrip(), attr)
                if ja:
                    indent = len(line) - len(line.lstrip(' '))
                    self.stdscr.addstr(row + 1, indent, _fit(ja.strip(), 79 - indent).rstrip(), self._cp(_CP_SEEN) | curses.A_DIM | curses.A_SMALL)
            except curses.error:
                pass
            row += need
        self.stdscr.refresh()
        return True

    def _send_ja(self, msg: str) -> None:
        """英語＋日本語のとき、メッセージの日本語訳をブラウザ版に知らせる（メッセージの下に併記する。端末では何もしない）"""
        if get_lang() == 'enja':
            s = msg.strip()   # 問いかけは末尾に空白があり（'Save and quit? (y/n) '）、--More-- を外すと空白が消えるので、両方で引く
            ja = ja_of(msg) or ja_of(s) or ja_of(s + ' ') or ja_of('  ' + s) or ''
            curses.effect({'type': 'msgja', 'en': msg, 'ja': ja.strip()})

    def show_message(self, msg: str) -> None:
        """即座に 1 件表示する（キュー経由しない）。"""
        self._send_ja(msg)
        self._raw_message(msg)
        self._last_msg = msg

    # =========================================================================
    # 入力
    # =========================================================================

    async def _getch(self, hint: str = 'any', keys: str = '') -> int:
        """
        curses getch のラッパー。stdscr が None なら -1 を返す。
        hint / keys は何の入力を待っているか（スマホ版がボタンの出し分けに使う。端末では無視）:
          command / direction / more / char（keys = 受け付ける文字）/ text / name / list（keys = 選べる記号）/ any
        """
        if self.stdscr is None:
            return -1
        curses.input_hint(hint, keys)
        return await self.stdscr.getch()

    async def _wait_advance(self) -> None:
        """スペース・エンター・エスケープで進む --More-- キー待ち。"""
        _ADVANCE = {ord(' '), ord('\n'), ord('\r'), 27}
        while True:
            ch = await self._getch('more')
            if ch in (-1, curses.KEY_RESIZE):
                continue
            if ch in _ADVANCE:
                break

    async def get_command(self) -> tuple[str, str]:
        """
        キー入力を待ち (action, key) を返す。
        未割り当てキーは action='noop' で返す。
        キー待ちの前にキューに溜まったメッセージをフラッシュする。

        処理順序:
          1. 整数コード (_INT_KEY_MAP): 矢印キー・テンキー NumLock OFF
          2. 文字コード (KEY_MAP): vi キー・テンキー NumLock ON（数字）・その他
        """
        await self.flush_messages()

        while True:
            ch = await self._getch('command')
            if ch == -1:
                continue

            # 矢印キー・テンキー NumLock OFF（整数コードで届く）
            int_action = _INT_KEY_MAP.get(ch)
            if int_action is not None:
                return int_action, ''

            try:
                key = chr(ch)
            except (ValueError, OverflowError):
                key = ''

            action = KEY_MAP.get(key, 'noop')

            if action == 'repeat_msg':
                self._raw_message(f"  {self._last_msg}")
                continue
            if action == 'redraw':
                if self.stdscr:
                    self.stdscr.clear()
                    self.stdscr.refresh()
                return 'redraw', key

            return action, key

    async def prompt_char(self, msg: str, valid: str = "") -> str:
        """
        1 文字入力プロンプト。
        valid が空でなければそのいずれかが入力されるまで繰り返す。
        ESC / Q で空文字を返す。
        """
        self._raw_message(msg)
        while True:
            ch = await self._getch('char', valid)
            if ch in (27, ord('Q')):   # ESC
                self.clear_message()
                return ''
            try:
                c = chr(ch)
            except (ValueError, OverflowError):
                continue
            if not valid or c in valid:
                self.clear_message()
                return c

    async def prompt_str(self, msg: str) -> str:
        """
        1 行テキスト入力プロンプト。
        Enter で確定、ESC でキャンセル（空文字を返す）。
        """
        if self.stdscr is None:
            return ''
        self._raw_message(msg)
        curses.echo()
        curses.curs_set(1)
        buf: list[str] = []
        try:
            while True:
                ch = await self._getch('text')
                if ch == 27:
                    buf = []
                    break
                if ch in (10, 13):
                    break
                if ch in (8, 127, curses.KEY_BACKSPACE):
                    if buf:
                        buf.pop()
                elif 32 <= ch < 127:
                    buf.append(chr(ch))
        finally:
            curses.noecho()
            curses.curs_set(0)
        self.clear_message()
        return ''.join(buf)

    # =========================================================================
    # 描画：メイン
    # =========================================================================

    def effect(self, kind: str, **data) -> None:
        """画面の演出のきっかけを知らせる（ブラウザの 3D 版が使う。端末では何もしない）。"""
        curses.effect({'type': kind, **data})

    async def effect_wait(self, kind: str, ms: int, **data) -> None:
        """演出を知らせ、3D 版ではそれが終わるまで待つ（階段を下りる・落とし穴に落ちる。端末では待たない）。"""
        self.effect(kind, **data)
        if curses.variant() == '3d':
            await curses.napms(ms)

    async def effect_pause(self, ms: int) -> None:
        """先に知らせた演出が終わるまで待つ（3D 版だけ。知らせと待ちの間に、ほかの知らせを挟みたいとき）。"""
        if curses.variant() == '3d':
            await curses.napms(ms)

    MISSILE_STEP_MS = 35   # 投げた物が 1 マス進む間

    # 杖の光線の色（炎 = 赤、冷気 = 水色、電撃 = 黄、魔法の矢 = 白）
    BOLT_CP = {'fire': _CP_MONSTER, 'cold': _CP_STAIRS, 'electric': _CP_GOLD, 'magic missile': _CP_DEFAULT}

    async def animate_bolt(self, bolt: dict, direction: tuple, dungeon, player, monsters, objects) -> None:
        """杖の光線が飛ぶ様子（5.4 と同じく、向きに合わせた | - / \\ の字で）。当たったら当てた演出も。"""
        dy, dx = direction
        ch = '|' if dx == 0 else '-' if dy == 0 else '\\' if dy == dx else '/'
        await self.animate_missile(bolt['path'], ch, dungeon, player, monsters, objects,
                             cp=self.BOLT_CP.get(bolt['name'], _CP_DEFAULT))
        if bolt['hit']:
            y, x, dmg, killed = bolt['hit']
            self.effect('hit', y=y, x=x, dmg=dmg, killed=killed)

    async def animate_missile(
        self, path: list, ch: str,
        dungeon: "Dungeon", player: "Player", monsters: list, objects: list,
        cp: Optional[int] = None,
    ) -> None:
        """投げた物が飛んでいく様子を見せる（5.4 の do_motion と同じく 1 マスずつ）。目が見えないときは出さない。"""
        if self.stdscr is None or not path or player.status.blind:
            return
        attr = self._cp(cp if cp is not None else _TILE_CP.get(ch, _CP_ITEM)) | curses.A_BOLD
        step = self.MISSILE_STEP_MS
        self.draw_all(dungeon, player, monsters, objects)   # 持ち物の一覧などが出たままにならないよう、先に地図に戻す
        if curses.missile([list(p) for p in path], ch, attr, step):
            await curses.napms(step * len(path))   # 画面側が動かし終わるまで待つ（当たった知らせが先に出ないように）
            return
        for y, x in path:
            self.draw_all(dungeon, player, monsters, objects)
            self._addch(y, x, ch, attr)
            self.stdscr.refresh()
            await curses.napms(step)
        self.draw_all(dungeon, player, monsters, objects)

    def draw_all(
        self,
        dungeon:  "Dungeon",
        player:   "Player",
        monsters: list = [],
        objects:  list = [],
    ) -> None:
        """マップ＋ステータスバーを一括描画する。"""
        if self.stdscr is None:
            return
        self.clear_message()
        self._draw_map(dungeon, player, monsters, objects)
        self._draw_status_bar(player)
        self.stdscr.refresh()

    # =========================================================================
    # 描画：マップ
    # =========================================================================

    def _is_visible(
        self, dungeon: "Dungeon", player: "Player", y: int, x: int
    ) -> bool:
        """座標 (y, x) がプレイヤーに現在見えるかを判定する。"""
        dy = abs(y - player.y)
        dx = abs(x - player.x)

        # 盲目: 自分のいるマスのみ
        if player.status.blind:
            return dy == 0 and dx == 0

        # 隣接マスは常に見える
        if dy <= 1 and dx <= 1:
            return True

        # プレイヤーが部屋内にいる場合は同じ部屋全体が見える（明るい部屋のみ）
        p_room = dungeon.find_room_at(player.y, player.x)
        if p_room is None or p_room.is_dark or p_room.is_maze:
            return False   # 通路 or 暗い部屋 or 迷路部屋: 隣接のみ

        # 暗い部屋でランプがあれば LAMPDIST 以内も見える
        # (将来: ランプアイテム実装後に拡張)

        # 同じ部屋のタイルは見える
        t_room = dungeon.find_room_at(y, x)
        if t_room is p_room:
            return True

        # 部屋の境界ドアも見える
        tile = dungeon.get_tile(y, x)
        return (
            tile.ch == CH_DOOR
            and p_room.top  <= y <= p_room.bottom
            and p_room.left <= x <= p_room.right
        )

    def _tile_attr(self, ch: str, visible: bool) -> int:
        """タイル文字と可視性からcurses表示属性を返す。"""
        if not visible:
            # 既訪問タイル: 薄く表示
            return self._cp(_CP_SEEN) | curses.A_DIM

        cp   = _TILE_CP.get(ch, _CP_DEFAULT)
        attr = self._cp(cp)

        # アイテム系は太字で強調
        if ch in ('!', '?', ':', ')', ']', '=', '/', ',', '$', '*', '%'):
            attr |= curses.A_BOLD
        elif ch == '#':
            attr |= curses.A_DIM

        return attr

    def _draw_map(
        self,
        dungeon:  "Dungeon",
        player:   "Player",
        monsters: list,
        objects:  list,
    ) -> None:
        """マップ部分（Row 1–22）を描画する。"""
        if self.stdscr is None:
            return

        # 位置インデックス構築（死亡済みモンスターは除外）
        mon_at: dict[tuple[int, int], object] = {
            (m.y, m.x): m for m in monsters if m.is_alive
        }
        obj_at: dict[tuple[int, int], str] = {
            (o.y, o.x): o.ch for o in objects
        }
        sense = getattr(dungeon, 'sense_monsters', False)   # 古いセーブには無い

        for y in range(self.MAP_TOP, self.MAP_BOT + 1):
            for x in range(80):
                tile    = dungeon.get_tile(y, x)
                visible = self._is_visible(dungeon, player, y, x)

                if visible:
                    tile_room = dungeon.find_room_at(y, x)
                    # 暗い部屋は床だけ覚えない（Rogue 5.4 の erase_lamp は離れたとき FLOOR だけ消す。壁・扉・階段・アイテムは残る）
                    if tile_room is None or not tile_room.is_dark or tile.ch != CH_FLOOR:
                        dungeon.mark_seen(y, x)

                seen    = bool(tile.flags & F_SEEN)

                # 魔物検知の薬を飲んだ階: 見えない所（壁の向こう・暗闇・透明）の敵も反転で出す
                if sense and (y, x) in mon_at and (y, x) != (player.y, player.x):
                    m = mon_at[(y, x)]
                    if not visible or ((m.flags & ISINVIS) and not player.status.can_see_invisible):
                        mch = m.ch
                        if player.status.hallucinating:
                            mch = chr(random.randint(ord('A'), ord('Z')))
                        self._addch(
                            y, x, mch,
                            self._cp(_CP_MONSTER) | curses.A_BOLD | curses.A_REVERSE,
                        )
                        continue

                if not visible and (not seen or player.status.blind):
                    self._addch(y, x, ' ')
                    continue

                # プレイヤー自身（不可視中は床タイルとして描画）
                if y == player.y and x == player.x:
                    if player.status.invisible:
                        ch = tile.ch if tile.ch else ' '
                        self._addch(y, x, ch, self._tile_attr(ch, visible))
                    else:
                        self._addch(
                            y, x, '@',
                            self._cp(_CP_PLAYER) | curses.A_BOLD,
                        )
                    continue

                if visible:
                    # モンスター（幻覚中はランダム大文字）
                    if (y, x) in mon_at:
                        m = mon_at[(y, x)]
                        # 不可視モンスター: see invisible がなければ描画しない
                        if (m.flags & ISINVIS) and not player.status.can_see_invisible:
                            pass  # fall through to tile drawing
                        else:
                            mch = m.ch
                            if player.status.hallucinating:
                                mch = chr(random.randint(ord('A'), ord('Z')))
                            self._addch(
                                y, x, mch,
                                self._cp(_CP_MONSTER) | curses.A_BOLD,
                            )
                            continue

                    # アイテム（幻覚中はランダムアイテム文字）
                    if (y, x) in obj_at:
                        och = obj_at[(y, x)]
                        if player.status.hallucinating:
                            och = random.choice('!?:)]=/')
                        cp = _TILE_CP.get(och, _CP_ITEM)
                        self._addch(
                            y, x, och,
                            self._cp(cp) | curses.A_BOLD,
                        )
                        continue

                # タイル本体（visible or seen）
                ch = tile.ch if tile.ch else ' '
                self._addch(y, x, ch, self._tile_attr(ch, visible))

    def _addch(self, y: int, x: int, ch: str, attr: int = 0) -> None:
        """curses.addch の安全ラッパー。右下端の例外を無視する。"""
        if self.stdscr is None:
            return
        try:
            self.stdscr.addch(y, x, ch, attr)
        except curses.error:
            pass   # 右下端への書き込みは無視

    # =========================================================================
    # 描画：ステータスバー
    # =========================================================================

    def _draw_status_bar(self, player: "Player") -> None:
        """Row 23 にステータスバーを描画する。"""
        if self.stdscr is None:
            return
        with lang_as('ja' if get_lang() == 'enja' else get_lang()):   # 英語＋日本語でも状態行は日本語（1 行に併記する余裕がない）
            line = _fit(player.status_line(), 80)
            hunger = tr(player.hunger_state) if player.hunger_state else ''
        attr = self._cp(_CP_STATUS) | curses.A_BOLD
        try:
            self.stdscr.addstr(self.STATUS_ROW, 0, line, attr)
        except curses.error:
            pass
        # 空腹状態を目立つ色でハイライト描画（判定は英語のキー、表示は訳語）
        state = player.hunger_state
        if state:
            if state == "Faint":
                h_attr = self._cp(_CP_MONSTER) | curses.A_BOLD | curses.A_REVERSE
            elif state == "Weak":
                h_attr = self._cp(_CP_MONSTER) | curses.A_BOLD
            else:  # Hungry
                h_attr = self._cp(_CP_GOLD) | curses.A_BOLD
            idx = line.find(hunger)
            col = text_width(line[:idx]) if idx >= 0 else -1
            if col >= 0:
                try:
                    self.stdscr.addstr(self.STATUS_ROW, col, hunger, h_attr)
                except curses.error:
                    pass

    # =========================================================================
    # インベントリ画面
    # =========================================================================

    async def show_inventory(
        self,
        player:           "Player",
        title:            str  = "",
        type_filter:      str  = "",
        display_only:     bool = False,
        include_equipped: bool = False,
    ) -> Optional[str]:
        """
        インベントリ画面を表示し、選択されたスロット文字を返す。
        キャンセル（ESC）の場合は None を返す。

        type_filter: 絞り込む表示文字（空文字 = 全表示）
        """
        if self.stdscr is None:
            return None

        items = sorted(player.pack.items())
        if type_filter:
            items = [
                (ch, it) for ch, it in items
                if getattr(it, 'ch', '') == type_filter
                   or getattr(it, 'o_type', '') == type_filter
            ]

        # 装備中アイテム: include_equipped=True のときのみ表示・選択可能
        equip_slots: list[tuple[str, str]] = []
        if include_equipped:
            if player.weapon is not None:
                name = getattr(player.weapon, 'name', repr(player.weapon))
                equip_slots.append(('=', tr("Wielding: {name}", name=name)))
            if player.armor is not None:
                name = getattr(player.armor, 'name', repr(player.armor))
                equip_slots.append(('[', tr("Wearing:  {name}", name=name)))
            for slot_idx, ring in enumerate(player.rings):
                if ring is not None:
                    key  = '(' if slot_idx == 0 else ')'
                    name = getattr(ring, 'name', repr(ring))
                    label = (tr("Left ring: {name}", name=name) if slot_idx == 0
                             else tr("Right ring: {name}", name=name))
                    equip_slots.append((key, label))

        if not items and not equip_slots:
            self.add_message(tr('You are carrying nothing.'))
            await self.flush_messages()
            return None

        # ヘッダ行数: タイトル + セパレータ + 装備スロット行 + 装備セパレータ
        header_rows = 2
        if equip_slots:
            header_rows += len(equip_slots) * (2 if get_lang() == 'enja' else 1) + 1

        # 1ページに表示できるアイテム数
        # row 22 をフッタ、row 21 をスクロール表示に使い、残りをアイテム領域とする
        page_size = 21 - header_rows

        valid_slots = {ch for ch, _ in items}
        if include_equipped:
            valid_slots |= {key for key, _ in equip_slots}

        offset = 0  # スクロールオフセット

        if display_only:
            footer = tr("── Press any key to continue ──")
        elif include_equipped:
            footer = tr("── Select slot (a–z / = [ ( )) or ESC ──")
        else:
            footer = tr("── ↑↓ to scroll  Select slot (a–w) or ESC ──")
        title = title or tr("Inventory")

        while True:
            self.stdscr.clear()
            row = 0

            # タイトル
            try:
                self.stdscr.addstr(row, 0, f" {title}", curses.A_BOLD)
                self._add_ja(row, 1 + text_width(title), title)
            except curses.error:
                pass
            row += 1
            try:
                self.stdscr.addstr(row, 0, " " + "─" * 38)
            except curses.error:
                pass
            row += 1

            # 装備スロット (include_equipped=True のみ)
            for key, label in equip_slots:
                below = self._ja_below(5 + text_width(label), label, 5)
                try:
                    self.stdscr.addstr(row, 0, f"  {key}) " + label)
                    if below:
                        self.stdscr.addstr(row + 1, 5, below, self._cp(_CP_SEEN) | curses.A_DIM | curses.A_SMALL)
                except curses.error:
                    pass
                row += 2 if below else 1
            if equip_slots:
                try:
                    self.stdscr.addstr(row, 0, " " + "─" * 38)
                except curses.error:
                    pass
                row += 1

            # パック内アイテム一覧 (スクロール対応)
            # 英語＋日本語で訳を次の行に添える品は 2 行使うので、ページに入る数は行で数える（shown）
            visible = items[offset:offset + page_size]
            shown = 0
            for ch, item in visible:
                name = getattr(item, 'name', None) or getattr(item, 'ch', '?')
                flags = getattr(item, 'o_flags', 0)
                o_type = getattr(item, 'o_type', '')
                if o_type in (CH_FOOD, CH_GOLD, CH_AMULET):
                    unid = False
                elif o_type in (CH_WEAPON, CH_ARMOR):
                    unid = not bool(flags & ISKNOW)
                else:
                    unid = not get_knowledge().is_known(o_type, getattr(item, 'o_which', 0))
                below = self._ja_below(6 + text_width(name), name, 6)
                if below and shown and row + 2 > 21:   # 訳の行まで入らなければ次のページへ
                    break
                try:
                    self.stdscr.addstr(row, 0, f"  {ch})  ")
                    self.stdscr.addstr(name, self._cp(_CP_GOLD) if unid else 0)
                    if below:
                        self.stdscr.addstr(row + 1, 6, below, self._cp(_CP_SEEN) | curses.A_DIM | curses.A_SMALL)
                    else:
                        self._add_ja(row, 6 + text_width(name), name)
                except curses.error:
                    pass
                row += 2 if below else 1
                shown += 1
                if row >= 21:
                    break

            # スクロールインジケータ（左寄せ。右に置くとスマホ版で一覧の幅が広がり字が小さくなる）
            if offset > 0:
                try:
                    self.stdscr.addstr(21, 4, tr("(↑ more)"))
                except curses.error:
                    pass
            if offset + shown < len(items):
                try:
                    self.stdscr.addstr(21, 16, tr("(↓ more)"))
                except curses.error:
                    pass

            try:
                self.stdscr.addstr(22, 0, f" {footer}")
            except curses.error:
                pass
            self.stdscr.refresh()

            inp = await self._getch('more' if display_only else 'list', ''.join(sorted(valid_slots)))

            # スクロール操作
            if inp == curses.KEY_UP and offset > 0:
                offset -= 1
                continue
            if inp == curses.KEY_DOWN and offset + shown < len(items):
                offset += 1
                continue
            if inp == curses.KEY_PPAGE:
                offset = max(0, offset - page_size)
                continue
            if inp == curses.KEY_NPAGE:
                offset = min(max(0, len(items) - 1), offset + max(1, shown)) if offset + shown < len(items) else offset
                continue

            if display_only:
                return None

            if inp == 27:   # ESC
                return None
            try:
                c = chr(inp)
            except (ValueError, OverflowError):
                continue
            if c in valid_slots:
                return c

    # =========================================================================
    # アイテム検出表示（P_TFIND / S_FDET）
    # =========================================================================

    async def show_all_objects(
        self,
        dungeon:     "Dungeon",
        player:      "Player",
        monsters:    list,
        floor_items: list,
        title_msg:   str = "",
    ) -> None:
        """
        全フロアアイテムをマップ上に重ねて表示し、キー入力待ちする。
        Rogue 5.4 P_TFIND / S_FDET 準拠。
        """
        if self.stdscr is None:
            return
        self.redraw(dungeon, player, monsters, floor_items)
        for fi in floor_items:
            och = getattr(fi, 'ch', None) or getattr(getattr(fi, 'item', fi), 'o_type', '?')
            item = getattr(fi, 'item', fi)
            ch = getattr(item, 'o_type', getattr(item, 'ch', '?'))
            y  = getattr(fi, 'y', getattr(item, 'y', None))
            x  = getattr(fi, 'x', getattr(item, 'x', None))
            if y is None or x is None:
                continue
            try:
                self.stdscr.addch(y, x, ch, self._cp(_CP_ITEM) | curses.A_BOLD | curses.A_REVERSE)
            except curses.error:
                pass
        title_msg = title_msg or tr("You sense the presence of objects.")
        if not floor_items:
            title_msg = tr("You sense no objects nearby.")
        self._send_ja(title_msg)
        try:
            self.stdscr.addstr(
                self.MSG_ROW, 0, _fit(self._with_more(title_msg)), curses.A_BOLD,
            )
        except curses.error:
            pass
        self.stdscr.refresh()
        await self._wait_advance()

    # =========================================================================
    # モンスター検出表示（P_MFIND）
    # =========================================================================

    async def show_all_monsters(
        self,
        dungeon:  "Dungeon",
        player:   "Player",
        monsters: list,
    ) -> None:
        """
        全モンスターをマップ上に重ねて表示し、キー入力待ちする。
        Rogue 5.4 P_MFIND 準拠: 壁越し・暗闇を無視して全モンスターを一時表示。
        """
        if self.stdscr is None:
            return
        self.redraw(dungeon, player, monsters, [])
        for m in monsters:
            if not m.is_alive:
                continue
            mch = m.ch
            if player.status.hallucinating:
                mch = chr(random.randint(ord('A'), ord('Z')))
            try:
                self.stdscr.addch(
                    m.y, m.x, mch,
                    self._cp(_CP_MONSTER) | curses.A_BOLD | curses.A_REVERSE,
                )
            except curses.error:
                pass
        self._send_ja(tr("You can sense the presence of monsters."))
        try:
            self.stdscr.addstr(
                self.MSG_ROW, 0,
                _fit(self._with_more(tr("You can sense the presence of monsters."))),
                curses.A_BOLD,
            )
        except curses.error:
            pass
        self.stdscr.refresh()
        await self._wait_advance()

    # =========================================================================
    # 情報画面
    # =========================================================================

    async def show_help(self) -> None:
        """ヘルプ画面を表示し、キー待ちする。"""
        if self.stdscr is None:
            return
        if await self._lines_ja([tr(l) for l in _HELP_LINES], wait=self._getch):
            await self._getch()
            return
        self.stdscr.clear()
        for i, line in enumerate(_HELP_LINES):
            if i >= 23:
                break
            try:
                self.stdscr.addstr(i, 0, _fit(tr(line)).rstrip())
            except curses.error:
                pass
        self.stdscr.refresh()
        await self._getch()

    async def show_status(self, player: "Player") -> None:
        """プレイヤーのステータス詳細画面を表示する（'@' コマンド）。"""
        if self.stdscr is None:
            return
        if await self._lines_ja([tr(" Character Status"), " " + "─" * 30, *player.detail_lines(), "", tr(" Press any key...")], wait=self._getch):
            await self._getch()
            return
        self.stdscr.clear()
        try:
            self.stdscr.addstr(0, 0, tr(" Character Status"), curses.A_BOLD)
            self.stdscr.addstr(1, 0, " " + "─" * 30)
        except curses.error:
            pass
        for i, line in enumerate(player.detail_lines(), 2):
            try:
                self.stdscr.addstr(i, 0, line)
            except curses.error:
                pass
        try:
            self.stdscr.addstr(
                len(player.detail_lines()) + 3, 0, tr(" Press any key...")
            )
        except curses.error:
            pass
        self.stdscr.refresh()
        await self._getch()

    async def show_discoveries(self, knowledge) -> None:
        """'D' コマンド: これまでに正体が分かった薬・巻物・指輪・杖の一覧（5.4 discovered の「*」）"""
        if self.stdscr is None:
            return
        from items import POTION_INFO, SCROLL_INFO, RING_INFO, STICK_INFO
        from constants import CH_POTION, CH_SCROLL, CH_RING, CH_STICK
        lines = [tr(" Discoveries"), " " + "─" * 30]
        for title, ch, table, kind in (("Potions", CH_POTION, POTION_INFO, 'potion'),
                                       ("Scrolls", CH_SCROLL, SCROLL_INFO, 'scroll'),
                                       ("Rings", CH_RING, RING_INFO, 'ring'),
                                       ("Wands and staffs", CH_STICK, STICK_INFO, 'stick')):
            names: list[str] = []
            for w, info in enumerate(table):
                if knowledge.is_known(ch, w):
                    n = tr_name(kind, info.name)
                    if ch == CH_STICK:
                        n = tr('{kind} of {name}', kind=tr_name('stick_kind', knowledge.stick_kind(w)), name=n)
                    if n not in names:   # 識別の巻物 5 種は 1 つの名前
                        names.append(n)
            if names:
                lines += ["", " " + tr(title)] + ["    " + n for n in names]
        if len(lines) == 2:
            lines += ["", tr("  You haven't found out what anything is yet.")]
        lines += ["", tr(" Press any key...")]
        if await self._lines_ja(lines, wait=self._getch):
            await self._getch()
            return
        for start in range(0, len(lines), 23):   # 入りきらなければページを分ける
            self.stdscr.clear()
            for i, line in enumerate(lines[start:start + 23]):
                try:
                    self.stdscr.addstr(i, 0, _fit(line), curses.A_BOLD if start + i == 0 else 0)
                except curses.error:
                    pass
            if start + 23 < len(lines):
                try:
                    self.stdscr.addstr(23, 0, tr(" Press any key..."), curses.A_DIM)
                except curses.error:
                    pass
            self.stdscr.refresh()
            await self._getch()

    async def identify_symbol(self) -> None:
        """'/' コマンド: 入力されたシンボルの意味を説明する。"""
        ch = await self.prompt_char(tr('What symbol would you like explained? '))
        if not ch:
            return
        if 'A' <= ch <= 'Z':
            desc = tr("A monster")
        else:
            desc = tr(_SYMBOL_DESC.get(ch, "Unknown symbol"))
        self.add_message(f"'{ch}' -- {desc}")
        await self.flush_messages()

    async def check_trap(self, dungeon: "Dungeon", player: "Player") -> None:
        """'^' コマンド: 足元のトラップを確認する。"""
        trap = dungeon.get_trap_at(player.y, player.x)
        if trap is not None and trap.known:
            _TRAP_NAMES = [
                "trap door", "arrow trap", "sleeping gas trap", "bear trap",
                "teleport trap", "dart trap", "rust trap", "mystery trap",
            ]
            name = tr_name('trap', _TRAP_NAMES[trap.which]
                           if 0 <= trap.which < len(_TRAP_NAMES) else "trap")
            self.add_message(tr('There is a {name} here!', name=name))
        else:
            self.add_message(tr("You don't see any traps."))
        await self.flush_messages()

    # =========================================================================
    # ゲーム開始 / 終了画面
    # =========================================================================

    async def name_entry_screen(self) -> tuple[str, str]:
        """
        名前入力画面。最大 23 文字、Enter で確定。Tab で表示言語（英語 / 日本語）を切り替える。
        続けて好きな果物（5.4 の fruit。粘菌の名前になる）を聞く。空のまま Enter なら前回の果物（初めては slime-mold）。
        (名前, 果物) を返す。名前を空のまま Enter した場合は名前は空文字。
        """
        if self.stdscr is None:
            return '', cfg_get('fruit') or 'slime-mold'

        _MAX_NAME = 23
        buf: list[str] = []
        # ブラウザ版: 端末でゲームを起動したように、前回開いた日時（Last login）と「$ rogue」を上に出す。初めてのときは Last login を出さない
        boot: list[str] = []
        if curses.is_web():
            last = cfg_get('last_login')
            if isinstance(last, str) and last:
                boot.append(f"Last login: {last} on ttys000")
            boot.append("$ rogue")
            cfg_set('last_login', curses.login_time())

        try:
            curses.curs_set(1)
        except curses.error:
            pass

        while True:
            self.stdscr.clear()
            # 3D 版はロゴの下に水色の「3D」を添え、ロゴを上に、入力欄を下に寄せる（右に並べるとスマホの幅に収まらない）
            is3d = curses.variant() == '3d'
            top, row = ((2, 15) if boot else (1, 14)) if is3d else (3, 12)
            for i, line in enumerate(boot):
                try:
                    self.stdscr.addstr(top - len(boot) + i if is3d else i, 0, line, self._cp(_CP_SEEN))
                except curses.error:
                    pass
            for i, line in enumerate(_TITLE_BANNER):
                try:
                    self.stdscr.addstr(i + top, 0, line, self._cp(_CP_PLAYER) | curses.A_BOLD)
                    if is3d:
                        self.stdscr.addstr(i + top + 6, 30, _TITLE_3D[i], self._cp(_CP_STAIRS) | curses.A_BOLD)
                except curses.error:
                    pass

            prompt   = tr("  Enter your name: ")
            name_str = ''.join(buf)
            try:
                self.stdscr.addstr(row, 0, prompt, curses.A_BOLD)
                self.stdscr.addstr(row, text_width(prompt), name_str)
                self.stdscr.addstr(
                    row + 2, 0,
                    tr("  (Up to {n} characters  |  Enter to confirm)", n=_MAX_NAME),
                )
                self.stdscr.addstr(row + 4, 0, _LANG_HINT[get_lang()])
            except curses.error:
                pass
            try:   # 原作の著作権表示（ライセンスの条件。全文は LICENSE.txt と説明書）
                self.stdscr.addstr(21, 2, "Original Rogue (C) 1980-1985, 1999")
                self.stdscr.addstr(22, 2, "Michael Toy, Ken Arnold and Glenn Wichman")
            except curses.error:
                pass

            try:
                self.stdscr.move(row, text_width(prompt) + text_width(name_str))
            except curses.error:
                pass

            self.stdscr.refresh()

            ch = await self._getch('name')
            if ch in (10, 13):          # Enter
                break
            if ch == 9:                 # Tab: 言語切り替え（英語 → 日本語 → 英語＋日本語。英語＋日本語はブラウザ版だけ）
                set_lang(_next_lang(get_lang()))
                continue
            if ch in (8, 127, curses.KEY_BACKSPACE):
                if buf:
                    buf.pop()
            elif (ch >= 32 and ch not in _SPECIAL_KEY_CODES and chr(ch).isprintable()
                  and len(buf) < _MAX_NAME):
                buf.append(chr(ch))   # 日本語の名前も入れられる（Windows Terminal の IME・スマホのキーボード）

        name = ''.join(buf)
        fruit = await self._fruit_entry(row, prompt, name)
        try:
            curses.curs_set(0)
        except curses.error:
            pass
        return name, fruit

    async def _fruit_entry(self, row: int, name_prompt: str, name: str) -> str:
        """名前の下で好きな果物を聞く（5.4 の fruit オプション）。空なら前回の果物"""
        _MAX_FRUIT = 16
        last = cfg_get('fruit')
        last = last if isinstance(last, str) and last else 'slime-mold'
        shown = tr_name('food', last) if last == 'slime-mold' else last
        buf: list[str] = []
        while True:
            prompt = tr("  Favorite fruit: ")
            for r in range(row, row + 5):
                try:
                    self.stdscr.move(r, 0)
                    self.stdscr.clrtoeol()
                except curses.error:
                    pass
            try:
                self.stdscr.addstr(row, 0, name_prompt, curses.A_BOLD)
                self.stdscr.addstr(row, text_width(name_prompt), name)
                self.stdscr.addstr(row + 1, 0, prompt, curses.A_BOLD)
                self.stdscr.addstr(row + 1, text_width(prompt), ''.join(buf))
                self.stdscr.addstr(row + 3, 0, tr("  (Enter with nothing typed: {fruit})", fruit=shown))
                self.stdscr.move(row + 1, text_width(prompt) + text_width(''.join(buf)))
            except curses.error:
                pass
            self.stdscr.refresh()
            ch = await self._getch('text')
            if ch in (10, 13):
                break
            if ch == 27:
                buf = []
                break
            if ch in (8, 127, curses.KEY_BACKSPACE):
                if buf:
                    buf.pop()
            elif (ch >= 32 and ch not in _SPECIAL_KEY_CODES and chr(ch).isprintable()
                  and len(buf) < _MAX_FRUIT):
                buf.append(chr(ch))
        fruit = ''.join(buf).strip() or last
        cfg_set('fruit', fruit)
        return fruit

    @staticmethod
    def greeting_lines(name: str) -> tuple[list[str], Optional[str]]:
        """5.4 の起動の挨拶の行と、英語＋日本語のときに下へ添える日本語（それ以外は None）"""
        line = tr("Hello {name}, just a moment while I dig the dungeon...", name=name)
        lines = [line]
        if curses.is_web() and text_width(line) > 40:   # スマホの幅で切れないよう、名前の後ろで 2 行に
            i = line.find(name) + len(name)
            if line.find(name) >= 0 and i < len(line):
                if line[i] in ',、。':
                    i += 1
                lines = [line[:i], line[i:].strip()]
        ja = None
        if get_lang() == 'enja':
            with lang_as('ja'):
                ja = tr("Hello {name}, just a moment while I dig the dungeon...", name=name)
        return lines, ja

    async def greeting(self, name: str) -> None:
        """5.4 の起動の挨拶。迷宮を作る前に、端末の左上に一行だけ出す（3D 版は階を作る演出の中に出すので、ここでは出さない）"""
        if self.stdscr is None or curses.variant() == '3d':
            return
        self.stdscr.clear()
        lines, ja = self.greeting_lines(name)
        for r, l in enumerate(lines):
            try:
                self.stdscr.addstr(r, 0, l)
            except curses.error:
                pass
        if ja:   # 英語＋日本語: 下に日本語を灰色で添える
            try:
                self.stdscr.addstr(len(lines), 0, _fit(ja, 79), self._cp(_CP_SEEN) | curses.A_DIM | curses.A_SMALL)
            except curses.error:
                pass
        self.stdscr.refresh()
        await curses.napms(900)

    async def choose_language(self) -> bool:
        """'o' コマンド: 表示言語を切り替える。切り替えたら True。"""
        if curses.is_web():   # ブラウザ版: 英語＋日本語も選べる
            c = await self.prompt_char(tr("Language: (e)nglish, (j)apanese or (b)oth? "), "ejb")
        else:
            c = await self.prompt_char(tr("Language: (e)nglish or (j)apanese? "), "ej")
        if not c:
            return False
        set_lang({'j': 'ja', 'b': 'enja'}.get(c, 'en'))
        return True

    async def title_screen(self) -> None:
        """タイトル画面を表示する。"""
        if self.stdscr is None:
            return
        self.stdscr.clear()
        lines = [""] + _TITLE_BANNER + [
            "",
            tr("     Explore the Dungeon of Doom."),
            tr("     Retrieve the Amulet of Yendor from floor 26."),
            "",
            tr("              Press any key to begin..."),
        ]
        for i, line in enumerate(lines):
            try:
                self.stdscr.addstr(i + 5, 0, line,
                                   self._cp(_CP_PLAYER) | curses.A_BOLD)
            except curses.error:
                pass
        self.stdscr.refresh()
        await self._getch()

    # 5.4 rip.c の墓標（日本語のときは上の 3 行だけ差し替える）
    _RIP = [
        "                       __________",
        "                      /          \\",
        "                     /    REST    \\",
        "                    /      IN      \\",
        "                   /     PEACE      \\",
        "                  /                  \\",
        "                  |                  |",
        "                  |                  |",
        "                  |                  |",
        "                  |                  |",
        "                  |                  |",
        "                 *|     *  *  *      | *",
        "         ________)/\\\\_//(\\/(/\\)/\\//\\/|_)_______",
    ]
    _RIP_JA_TOP = [
        "                     /  安らかに  \\",
        "                    /     眠れ     \\",
        "                   /                \\",
    ]

    def tomb_lines(self, name: str, cause: str, gold: int) -> list[str]:
        """5.4 death の墓標に、名前・金貨・死因・年を刻んだ行（見た目の幅で並べる。全角は 2 桁）"""
        import time as _time
        ja = get_lang() == 'ja'
        art = list(self._RIP)
        if ja:
            art[2:5] = self._RIP_JA_TOP
        # 死因 → 墓の 2 行（5.4: "killed by a" の下に怪物の名前。餓死は "killed by" / "starvation"）
        if cause == "starved to death":
            l1, l2 = (("飢えて", "死んだ") if ja else ("killed by", "starvation"))
        else:
            killer = cause[len("killed by "):] if cause.startswith("killed by ") else cause
            art_word = ''
            for a in ("an ", "a "):
                if killer.startswith(a):
                    art_word, killer = a.strip(), killer[len(a):]
                    break
            if ja:
                k = tr_name('monster', killer)
                if k == killer:
                    k = {"monster": "怪物", "arrow": "矢", "dart": "ダーツ", "bolt": "跳ね返った光線"}.get(killer, killer)
                l1, l2 = k, "に殺された"
            else:
                l1, l2 = ("killed by " + art_word).rstrip(), killer
        gold_s = f"金貨{gold}枚" if ja else f"{gold} Au"

        def cut(t: str, width: int = 18) -> str:   # 墓の中（18 桁）に収める
            out, w = [], 0
            for c in t:
                if w + char_width(c) > width:
                    break
                out.append(c)
                w += char_width(c)
            return ''.join(out)

        def put(line: str, col: int, t: str) -> str:   # 見た目の col 桁目から t を上書き
            cells: list[str] = []
            for c in line:
                cells.append(c)
                if char_width(c) == 2:
                    cells.append('')
            cells += [' '] * max(0, col + text_width(t) - len(cells))
            pos = col
            for c in t:
                if cells[pos] == '' and pos > 0:   # 全角の右半分を上書きするなら、左半分も空ける
                    cells[pos - 1] = ' '
                cells[pos] = c
                if char_width(c) == 2:
                    cells[pos + 1] = ''
                    pos += 2
                else:
                    pos += 1
            return ''.join(cells)

        for row, t in ((6, name), (7, gold_s), (8, l1), (9, l2)):
            t = cut(t)
            art[row] = put(art[row], max(19, 28 - (text_width(t) + 1) // 2), t)   # 5.4 center()
        art[10] = put(art[10], 26, "%4d" % _time.localtime().tm_year)
        return art

    async def tombstone(self, name: str, cause: str, gold: int) -> None:
        """死んだときの墓標（5.4 death）。3D 版も同じ字の画面（迷宮の中に墓を立てる案は違和感があり不採用。2026-11-27）"""
        if self.stdscr is None:
            return
        art = self.tomb_lines(name, cause, gold)
        self.stdscr.clear()
        top = 3 if curses.is_web() else 8   # スマホは上を詰める
        for i, line in enumerate(art):
            try:
                self.stdscr.addstr(top + i, 0, line, curses.A_BOLD if 6 <= i <= 10 else 0)
            except curses.error:
                pass
        below = top + len(art) + 2
        if get_lang() == 'enja':   # 英語＋日本語: 墓の下に、日本語の墓に刻む文を灰色で添える
            with lang_as('ja'):
                ja = self.tomb_lines(name, cause, gold)
            word = lambda i: ja[i].strip().strip('/|' + chr(92)).strip()
            for k, t in enumerate((word(2) + word(3),
                                   '　'.join([word(6), word(7), word(8) + word(9), word(10)]))):
                try:
                    self.stdscr.addstr(below + k, max(0, 28 - text_width(t) // 2), t,
                                       self._cp(_CP_SEEN) | curses.A_DIM | curses.A_SMALL)
                except curses.error:
                    pass
            below += 3
        try:
            self.stdscr.addstr(below, 0, tr("  Press any key to continue..."), curses.A_DIM)
        except curses.error:
            pass
        self.stdscr.refresh()
        await self._wait_advance()

    async def game_over(
        self,
        player: "Player",
        cause:  str  = "killed by a monster",
        rank:   int  = 0,
        scores: list = [],
    ) -> None:
        """
        ゲームオーバー画面を表示する。
          1ページ目: 死亡情報（死因・最終スコア・ランク通知）
          2ページ目: ハイスコア一覧
        """
        if self.stdscr is None:
            return
        score = player.gold + player.exp

        # ---- 死亡情報画面 ----
        self.stdscr.clear()
        lines = [
            tr("  You have died."),
            "",
            tr("  Cause:        {cause}", cause=tr_cause(cause)),
            "",
            tr("  Floor:        {n}", n=player.floor),
            tr("  Level:        {n}", n=player.level),
            tr("  Experience:   {n}", n=player.exp),
            tr("  Gold:         {n}", n=player.gold),
            tr("  Final Score:  {n}", n=score),
            "",
            (tr("  You placed #{rank} on the high score list!", rank=rank)
             if rank > 0
             else tr("  You did not make the high score list.")),
            "",
            tr("  Press any key to continue..."),
        ]
        if get_lang() == 'enja':   # 英語＋日本語: 行ごとに日本語訳を下に添える（空行は詰めて 1 行目から）
            row = 1
            for line in lines:
                if not line:
                    continue
                try:
                    self.stdscr.addstr(row, 0, line, curses.A_BOLD)
                    ja = ja_of(line)
                    if ja:
                        self.stdscr.addstr(row + 1, 0, ja, self._cp(_CP_SEEN) | curses.A_DIM | curses.A_SMALL)
                except curses.error:
                    pass
                row += 2
        else:
            for i, line in enumerate(lines, 5):
                if i >= 23:
                    break
                try:
                    self.stdscr.addstr(i, 0, line, curses.A_BOLD)
                except curses.error:
                    pass
        self.stdscr.refresh()
        await self._wait_advance()

        # ---- ハイスコア画面 ----
        if scores:
            await self.show_high_scores(scores, highlight_rank=rank)

    async def show_high_scores(self, scores: list, highlight_rank: int = 0) -> None:
        """
        ハイスコア一覧を表示してキー待ちする。
        highlight_rank > 0 の場合、その順位の行を強調表示する。
        scores は .score / .name / .cause / .floor / .gold を持つオブジェクトのリスト。
        """
        if self.stdscr is None:
            return
        self.stdscr.clear()

        sep = " " + "─" * 76
        hdr = (f"  {'#':>2}  {tr('Score'):>6}  {_fit(tr('Name'), 14)}  "
               f"{_fit(tr('Cause'), 26)}  {tr('Fl'):>2}  {tr('Gold'):>6}")

        bi = get_lang() == 'enja'   # 英語＋日本語: 死因の訳を次の行に添える
        row = 0
        title = tr(" Top 10 Rogues of the Dungeon of Doom")
        for text, attr in [
            (title, curses.A_BOLD),
            (sep,  0),
            (hdr,  curses.A_UNDERLINE),
            *([] if bi else [(sep, 0)]),
        ]:
            try:
                self.stdscr.addstr(row, 0, _fit(text).rstrip(), attr)
            except curses.error:
                pass
            row += 1
        if bi:
            self._add_ja(0, text_width(title), title)

        for i, e in enumerate(scores):
            if row >= (23 if bi else 22):
                break
            rank_n = i + 1
            line = (f"  {rank_n:>2}  {e.score:>6}  {_fit(e.name, 14)}  "
                    f"{_fit(tr_cause(e.cause), 26)}  {e.floor:>2}  {e.gold:>6}")
            if rank_n == highlight_rank:
                attr = self._cp(_CP_GOLD) | curses.A_BOLD
            else:
                attr = 0
            try:
                self.stdscr.addstr(row, 0, _fit(line).rstrip(), attr)
            except curses.error:
                pass
            row += 1
            ja = ja_of(tr_cause(e.cause)) if bi else None
            if ja and ja != tr_cause(e.cause) and row < 22:
                try:
                    self.stdscr.addstr(row, 30, _fit(ja, 26).rstrip(), self._cp(_CP_SEEN) | curses.A_DIM | curses.A_SMALL)
                except curses.error:
                    pass
                row += 1

        try:
            self.stdscr.addstr(
                min(row + (0 if bi else 1), 23), 0,
                tr(" Press any key to exit..."),
                curses.A_BOLD,
            )
        except curses.error:
            pass
        self.stdscr.refresh()
        await self._wait_advance()

    async def win_screen(self, player: "Player") -> None:
        """アミュレットを持って地上に帰還した場合の勝利画面。"""
        if self.stdscr is None:
            return
        self.stdscr.clear()
        score = player.gold + player.level * 100 + player.exp
        lines = [
            tr("  Congratulations!"),
            "",
            tr("  You have retrieved the Amulet of Yendor"),
            tr("  and escaped the Dungeon of Doom!"),
            "",
            tr("  Final score:    {n}", n=score),
            tr("  Deepest floor:  {n}", n=player.floor),
            tr("  Level:          {n}", n=player.level),
            tr("  Gold:           {n}", n=player.gold),
            "",
            tr("  Press any key to exit."),
        ]
        if await self._lines_ja(lines, self._cp(_CP_GOLD) | curses.A_BOLD, wait=self._getch):
            await self._getch()
            return
        for i, line in enumerate(lines, 5):
            try:
                self.stdscr.addstr(
                    i, 0, line,
                    self._cp(_CP_GOLD) | curses.A_BOLD,
                )
            except curses.error:
                pass
        self.stdscr.refresh()
        await self._getch()

    async def confirm_quit(self) -> bool:
        """'Q' コマンドの確認ダイアログ。'y' で True を返す。"""
        curses.flushinp()
        ch = await self.prompt_char(tr('Do you really want to quit? (y/n) '), "yn")
        return ch == 'y'

    async def confirm_save(self) -> bool:
        """'S' コマンドの確認ダイアログ。"""
        curses.flushinp()
        ch = await self.prompt_char(tr('Save and quit? (y/n) '), "yn")
        return ch == 'y'

    # =========================================================================
    # 方向入力
    # =========================================================================

    async def prompt_direction(self, msg: str = "") -> tuple[int, int]:
        """
        方向入力プロンプト。hjklyubn・矢印キー・テンキーから (dy, dx) を返す。
        ESC / スペース / Q でキャンセル → (0, 0) を返す。
        """
        _DIR_MAP: dict[str, tuple[int, int]] = {
            # vi キー
            'h': ( 0, -1), 'l': ( 0,  1),
            'k': (-1,  0), 'j': ( 1,  0),
            'y': (-1, -1), 'u': (-1,  1),
            'b': ( 1, -1), 'n': ( 1,  1),
            # テンキー NumLock ON（数字文字）
            '4': ( 0, -1), '6': ( 0,  1),
            '8': (-1,  0), '2': ( 1,  0),
            '7': (-1, -1), '9': (-1,  1),
            '1': ( 1, -1), '3': ( 1,  1),
        }
        self._raw_message(msg or tr("Which direction? "))
        while True:
            ch = await self._getch('direction')
            if ch in (27, ord(' '), ord('Q')):
                self.clear_message()
                return (0, 0)
            # 矢印キー・テンキー NumLock OFF（整数コード）
            if ch in _INT_DIR_MAP:
                delta = _INT_DIR_MAP[ch]
                self.clear_message()
                return delta
            try:
                c = chr(ch)
            except (ValueError, OverflowError):
                continue
            if c in _DIR_MAP:
                self.clear_message()
                return _DIR_MAP[c]

    # =========================================================================
    # ユーティリティ
    # =========================================================================

    def redraw(
        self,
        dungeon:  "Dungeon",
        player:   "Player",
        monsters: list = [],
        objects:  list = [],
    ) -> None:
        """Ctrl-R: 画面全体を再描画する。"""
        if self.stdscr:
            self.stdscr.clear()
        self.draw_all(dungeon, player, monsters, objects)

    def flash(self) -> None:
        """画面フラッシュ（ダメージ報告など）。"""
        if self.stdscr:
            try:
                curses.flash()
            except curses.error:
                pass


# ---------------------------------------------------------------------------
# curses.wrapper 用エントリポイント
# ---------------------------------------------------------------------------

async def run_with_curses(main_func) -> None:
    """
    curses.wrapper 相当の安全なラッパー。
    `main_func(ui: UI)` を呼び出す。例外時もターミナルを復元する。
    """
    import traceback as _tb
    ui = UI()
    try:
        ui.init()
        await main_func(ui)
    except (KeyboardInterrupt, SystemExit):
        raise
    except Exception as _exc:
        # クラッシュ内容を画面に表示してからキー待ち
        try:
            if ui.stdscr:
                ui.stdscr.clear()
                lines = _tb.format_exc().splitlines()
                for i, line in enumerate(lines[:21]):
                    try:
                        ui.stdscr.addstr(i, 0, line[:79])
                    except curses.error:
                        pass
                try:
                    ui.stdscr.addstr(22, 0, tr(" The game stopped because of an error. The details are in error.log."))
                    ui.stdscr.addstr(23, 0, tr(" Press any key to exit..."))
                except curses.error:
                    pass
                ui.stdscr.refresh()
                await ui.stdscr.getch()
        except Exception:
            pass
        with open("error.log", "a", encoding="utf-8") as _f:
            _f.write("=== crash ===\n")
            _tb.print_exc(file=_f)
        raise
    finally:
        ui.cleanup()
