#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
start_presentation.py
======================
Один скрипт для запуску всієї системи «Рейтинг команд»:

  1. Піднімає локальний веб-сервер у цій самій папці (де лежать
     index.html / admin.html).
  2. Визначає, скільки моніторів підключено до комп'ютера.
  3. Відкриває admin.html звичайним вікном на головному екрані.
  4. Відкриває index.html (презентацію) на ДРУГОМУ екрані й одразу
     розгортає його на весь екран.

Працює на Windows, macOS та Linux. Потрібен лише Python 3.8+ (він
майже завжди вже встановлений; якщо ні — python.org/downloads) і
встановлений Chrome або Edge (для позиціювання вікна на другому
моніторі та автоматичного повноекранного режиму). Якщо жодного з цих
браузерів не знайдено, презентація все одно відкриється — просто в
браузері за замовчуванням, і на весь екран доведеться натиснути F11
вручну.

ЗАПУСК:
    python start_presentation.py
    (або двічі клікнути start_windows.bat / start_mac_linux.command)

КОРИСНІ ПРАПОРЦІ:
    --port 8765        інший порт сервера (за замовчуванням 8765)
    --kiosk             повноекранний режим "кіоск" (без рамки Chrome,
                         вийти можна тільки Alt+F4 / Cmd+Q). За
                         замовчуванням використовується звичайний
                         повноекранний режим (як F11) — з нього можна
                         вийти тим самим F11.
    --no-admin          не відкривати вікно адмінки автоматично
                         (якщо ви керуєте з телефона чи іншого пристрою)
    --server-only        тільки підняти сервер, нічого не відкривати
"""

import argparse
import functools
import http.server
import json
import queue
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from http import HTTPStatus
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent

# Файл, у якому зберігаються всі дані застосунку (бали команд,
# презентація, колесо шансів). Перевизначається в main() прапорцем
# --data-file. Саме цей файл автоматично підвантажується сторінками
# (admin.html / index.html) при відкритті і перезаписується
# автозбереженням кожні 30с, при кожній зміні та при Ctrl+C.
DATA_FILE = SCRIPT_DIR / "data.json"

_file_lock = threading.Lock()
_sse_clients = {}
_sse_lock = threading.Lock()


def _read_data_file():
    with _file_lock:
        if not DATA_FILE.exists():
            return None
        try:
            return json.loads(DATA_FILE.read_text(encoding="utf-8"))
        except Exception:
            return None


def _write_data_file(data) -> None:
    with _file_lock:
        tmp = DATA_FILE.with_suffix(DATA_FILE.suffix + ".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(DATA_FILE)


def broadcast_save_now() -> int:
    """Попросити всі відкриті вкладки негайно зберегти дані (перед Ctrl+C)."""
    with _sse_lock:
        clients = list(_sse_clients.values())
    for q in clients:
        try:
            q.put_nowait("save-now")
        except Exception:
            pass
    return len(clients)


# ============================================================
# СЕРВЕР
# ============================================================

def find_free_port(preferred_port: int) -> int:
    """Знайти вільний порт, починаючи з preferred_port."""
    port = preferred_port
    for _ in range(50):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                port += 1
    raise RuntimeError("Не вдалося знайти вільний порт.")


class Handler(http.server.SimpleHTTPRequestHandler):
    """Роздає статичні файли (як раніше) + невеликий API для
    автозбереження/автозавантаження даних застосунку."""

    def log_message(self, fmt, *args):
        # Не засмічувати консоль частими запитами до /api/save
        if "/api/save" in (self.path or ""):
            return
        super().log_message(fmt, *args)

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")

    def do_OPTIONS(self):
        self.send_response(HTTPStatus.NO_CONTENT)
        self._cors()
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        if self.path == "/api/data":
            return self._handle_get_data()
        if self.path == "/api/events":
            return self._handle_sse()
        return super().do_GET()

    def do_POST(self):
        if self.path == "/api/save":
            return self._handle_save()
        self.send_error(HTTPStatus.NOT_FOUND)

    def _handle_get_data(self):
        data = _read_data_file()
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(HTTPStatus.OK)
        self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _handle_save(self):
        try:
            length = int(self.headers.get("Content-Length", 0) or 0)
            raw = self.rfile.read(length) if length else b""
            data = json.loads(raw.decode("utf-8")) if raw else None
            if isinstance(data, dict):
                _write_data_file(data)
            self.send_response(HTTPStatus.NO_CONTENT)
            self._cors()
            self.end_headers()
        except Exception as e:
            self.send_response(HTTPStatus.BAD_REQUEST)
            self._cors()
            self.end_headers()
            try:
                self.wfile.write(str(e).encode("utf-8"))
            except Exception:
                pass

    def _handle_sse(self):
        self.send_response(HTTPStatus.OK)
        self._cors()
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.end_headers()
        client_id = uuid.uuid4().hex
        q = queue.Queue()
        with _sse_lock:
            _sse_clients[client_id] = q
        try:
            while True:
                try:
                    msg = q.get(timeout=15)
                    self.wfile.write(f"event: {msg}\ndata: {{}}\n\n".encode("utf-8"))
                    self.wfile.flush()
                except queue.Empty:
                    self.wfile.write(b": ping\n\n")  # keep-alive
                    self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            with _sse_lock:
                _sse_clients.pop(client_id, None)


def start_server(directory: Path, port: int) -> http.server.ThreadingHTTPServer:
    """Підняти HTTP-сервер у фоновому потоці й повернути об'єкт сервера."""
    handler = functools.partial(Handler, directory=str(directory))
    httpd = http.server.ThreadingHTTPServer(("0.0.0.0", port), handler)
    httpd.daemon_threads = True  # щоб SSE-з'єднання не блокували вихід з програми
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd


# ============================================================
# ВИЗНАЧЕННЯ МОНІТОРІВ
# ============================================================

def get_monitors():
    """
    Повертає список моніторів [{x, y, width, height, is_primary}, ...]
    у координатах віртуального робочого столу, або None, якщо визначити
    не вдалося (модуль screeninfo відсутній і не встановився).
    """
    try:
        from screeninfo import get_monitors as _get_monitors
    except ImportError:
        print("Модуль 'screeninfo' відсутній — намагаюсь встановити автоматично...")
        installed = False
        for extra_args in ([], ["--break-system-packages"]):
            try:
                subprocess.run(
                    [sys.executable, "-m", "pip", "install", "--quiet", *extra_args, "screeninfo"],
                    check=True, timeout=60,
                )
                installed = True
                break
            except Exception:
                continue
        if not installed:
            print("Не вдалося встановити screeninfo автоматично. "
                  "Другий монітор доведеться позиціювати вручну "
                  "(або встановіть самостійно: pip install screeninfo).")
            return None
        try:
            from screeninfo import get_monitors as _get_monitors
        except ImportError:
            return None

    try:
        mons = _get_monitors()
        result = [
            {"x": m.x, "y": m.y, "width": m.width, "height": m.height,
             "is_primary": bool(getattr(m, "is_primary", False))}
            for m in mons
        ]
        return result if result else None
    except Exception as e:
        print(f"Не вдалося опитати монітори ({e}).")
        return None


def pick_primary_and_secondary(monitors):
    """Обрати головний і другий монітор зі списку. Повертає (primary, secondary|None)."""
    if not monitors:
        return None, None
    primary = next((m for m in monitors if m["is_primary"]), monitors[0])
    secondary = next((m for m in monitors if m is not primary), None)
    return primary, secondary


# ============================================================
# ПОШУК БРАУЗЕРА (Chrome / Edge / Chromium)
# ============================================================

def find_browser_executable():
    """Повертає шлях до Chrome/Edge/Chromium, або None, якщо не знайдено."""
    candidates = []

    if sys.platform.startswith("win"):
        import os
        env_paths = [
            os.environ.get("PROGRAMFILES", r"C:\Program Files"),
            os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)"),
            os.environ.get("LOCALAPPDATA", ""),
        ]
        rel_paths = [
            r"Google\Chrome\Application\chrome.exe",
            r"Microsoft\Edge\Application\msedge.exe",
            r"Chromium\Application\chrome.exe",
        ]
        for base in env_paths:
            for rel in rel_paths:
                if base:
                    candidates.append(str(Path(base) / rel))

    elif sys.platform == "darwin":
        candidates += [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
        ]

    else:  # Linux та інші
        for exe in ("google-chrome", "google-chrome-stable", "chromium-browser",
                    "chromium", "microsoft-edge"):
            found = shutil.which(exe)
            if found:
                candidates.append(found)

    for c in candidates:
        if c and Path(c).exists():
            return c
    return None


# ============================================================
# ВІДКРИТТЯ ВІКОН
# ============================================================

def open_admin_window(browser_exe, url, primary, profile_dir):
    """Відкрити admin.html звичайним вікном на головному екрані."""
    base = [browser_exe, f"--user-data-dir={profile_dir}",
            "--no-first-run", "--no-default-browser-check", "--new-window"]
    if primary:
        x, y = primary["x"] + 40, primary["y"] + 40
        w, h = min(1400, primary["width"] - 80), min(900, primary["height"] - 120)
        args = base + [f"--window-position={x},{y}", f"--window-size={w},{h}", url]
    else:
        args = base + [url]
    subprocess.Popen(args)


def open_presentation_window(browser_exe, url, secondary, kiosk, profile_dir):
    """Відкрити index.html на другому екрані й розгорнути на весь екран."""
    fullscreen_flag = "--kiosk" if kiosk else "--start-fullscreen"
    base = [browser_exe, f"--user-data-dir={profile_dir}",
            "--no-first-run", "--no-default-browser-check", "--new-window"]
    if secondary:
        x, y = secondary["x"], secondary["y"]
        args = base + [f"--window-position={x},{y}", fullscreen_flag, url]
    else:
        # Другого монітора не знайдено — відкриваємо на головному й
        # попереджаємо користувача.
        args = base + [fullscreen_flag, url]
    subprocess.Popen(args)


# ============================================================
# MAIN
# ============================================================

def main():
    parser = argparse.ArgumentParser(description="Запуск табло рейтингу команд + адмінки")
    parser.add_argument("--port", type=int, default=5500, help="Порт сервера (за замовчуванням 8765)")
    parser.add_argument("--kiosk", action="store_true", help="Режим кіоск (без рамки, вихід тільки Alt+F4/Cmd+Q)")
    parser.add_argument("--no-admin", action="store_true", help="Не відкривати вікно адмінки")
    parser.add_argument("--server-only", action="store_true", help="Тільки підняти сервер, нічого не відкривати")
    parser.add_argument("--data-file", type=str, default=None,
                         help="Шлях до файлу збереження даних (за замовчуванням data.json поруч зі скриптом)")
    args = parser.parse_args()

    global DATA_FILE
    DATA_FILE = Path(args.data_file).resolve() if args.data_file else (SCRIPT_DIR / "data.json")

    if not (SCRIPT_DIR / "index.html").exists():
        print(f"ПОМИЛКА: не знайдено index.html поруч зі скриптом ({SCRIPT_DIR}).\n"
              f"Переконайтесь, що start_presentation.py лежить у тій самій папці, що й index.html/admin.html.")
        sys.exit(1)

    port = find_free_port(args.port)
    httpd = start_server(SCRIPT_DIR, port)
    time.sleep(0.3)  # дати серверу піднятись
    base_url = f"http://localhost:{port}"
    print(f"✅ Сервер запущено: {base_url}")
    print(f"   Табло:  {base_url}/index.html")
    print(f"   Адмінка: {base_url}/admin.html")
    if DATA_FILE.exists():
        print(f"💾 Файл даних: {DATA_FILE} (знайдено — дані будуть автоматично завантажені)")
    else:
        print(f"💾 Файл даних: {DATA_FILE} (ще не існує — буде створений при першому збереженні)")
    print("   Автозбереження: після кожної зміни, кожні 30с і при Ctrl+C.")

    if args.server_only:
        print("Режим --server-only: браузер не відкриваю. Натисніть Ctrl+C, щоб зупинити сервер.")
    else:
        monitors = get_monitors()
        primary, secondary = pick_primary_and_secondary(monitors)

        if monitors:
            print(f"🖥  Знайдено моніторів: {len(monitors)}")
            for i, m in enumerate(monitors):
                tag = " (головний)" if m["is_primary"] else ""
                print(f"   [{i}] {m['width']}x{m['height']} на позиції ({m['x']},{m['y']}){tag}")
        if secondary:
            print(f"   Другий монітор: {secondary['width']}x{secondary['height']} "
                  f"на позиції ({secondary['x']},{secondary['y']})")
        else:
            print("⚠️  Другий монітор не знайдено автоматично. Презентація відкриється "
                  "на головному екрані — перетягніть її вікно на проектор і натисніть F11.")

        browser_exe = find_browser_executable()
        if browser_exe:
            print(f"🌐 Використовую браузер: {browser_exe}")
            # Один спільний тимчасовий профіль для обох вікон: це і окремий
            # від звичайного Chrome (щоб надійно застосовувались позиція й
            # повноекранний режим), і ЄДИНЕ сховище (localStorage), тому
            # адмінка й презентація синхронізуються в реальному часі.
            shared_profile_dir = tempfile.mkdtemp(prefix="camp_presentation_profile_")
            if not args.no_admin:
                open_admin_window(browser_exe, f"{base_url}/admin.html", primary, shared_profile_dir)
                time.sleep(1.2)  # дати Chrome повністю підняти профіль перед другим вікном
            open_presentation_window(browser_exe, f"{base_url}/index.html", secondary, args.kiosk, shared_profile_dir)
        else:
            print("⚠️  Не знайдено Chrome/Edge/Chromium — відкриваю у браузері за замовчуванням "
                  "(позиціювання на другому екрані та авто-повноекранний режим будуть недоступні; "
                  "натисніть F11 вручну після відкриття).")
            import webbrowser
            if not args.no_admin:
                webbrowser.open(f"{base_url}/admin.html")
                time.sleep(0.5)
            webbrowser.open(f"{base_url}/index.html")

    print("\nСервер працює. Не закривайте це вікно/термінал під час заходу.")
    print("Щоб зупинити — натисніть Ctrl+C.")
    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        print("\n💾 Прошу відкриті вкладки зберегти дані перед виходом...")
        notified = broadcast_save_now()
        if notified:
            time.sleep(1.5)  # дати браузеру час надіслати дані на /api/save
        print("Зупиняю сервер...")
        httpd.shutdown()


if __name__ == "__main__":
    main()