"""Подключает stick_proxy к main.py бэкенда сайта. Повторный запуск ничего не меняет.

Запуск на сервере: python3 install_proxy.py <каталог с main.py>. Печатает changed или same.
Перед правкой сохраняет main.py.before-stick, чтобы можно было откатиться.
"""
import ast
import shutil
import sys
from pathlib import Path

MARK = 'API_PREFIX = "/api"\n'
LINES = "from stick_proxy import router as stick_router  # игра Stick With It\napp.include_router(stick_router)\n\n"

folder = Path(sys.argv[1])
main = folder / "main.py"
source = main.read_text("utf-8")
module = Path(__file__).with_name("stick_proxy.py").read_text("utf-8")
ast.parse(module)
target = folder / "stick_proxy.py"
changed = not target.is_file() or target.read_text("utf-8") != module

if "stick_proxy" not in source:
    if source.count(MARK) != 1:
        sys.exit("main.py выглядит иначе, чем ожидалось: правку не вношу")
    patched = source.replace(MARK, LINES + MARK)
    ast.parse(patched)
    shutil.copy2(main, main.with_name("main.py.before-stick"))
    target.write_text(module, "utf-8")
    main.write_text(patched, "utf-8")
    changed = True
elif changed:
    target.write_text(module, "utf-8")
print("changed" if changed else "same")
