# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller spec for the AI Diplomacy web app (play_web.py).

Build (after `npm run build` in web_ui/):

    pyinstaller play_web.spec --noconfirm

Produces dist/AI-Diplomacy/ with AI-Diplomacy(.exe) inside — a self-contained
folder: engine map data, prompt files, and the built frontend are bundled.
Game saves are written to a `results/` folder next to the executable.
"""

import os

block_cipher = None

datas = [
    # Engine map definitions + SVG boards (Map() resolves these by package path).
    ("diplomacy/maps", "diplomacy/maps"),
    # Game.add_rule() parses the rulebook text at runtime.
    ("diplomacy/README_RULES.txt", "diplomacy"),
    # Prompt sets used by the agents.
    ("ai_diplomacy/prompts", "ai_diplomacy/prompts"),
    ("ai_diplomacy/prompts_simple", "ai_diplomacy/prompts_simple"),
    # Built frontend.
    ("web_ui/dist", "web_ui/dist"),
]

for source, _target in datas:
    if not os.path.exists(source):
        raise SystemExit(
            f"Missing {source}. Run `npm run build` in web_ui/ before PyInstaller."
        )

a = Analysis(
    ["play_web.py"],
    pathex=["."],
    binaries=[],
    datas=datas,
    hiddenimports=[],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    # The analysis/plotting stack is not used by the game path; keep the
    # bundle lean.
    excludes=[
        "matplotlib",
        "seaborn",
        "scipy",
        "statsmodels",
        "pandas",
        "sphinx",
        "pylint",
        "pytest",
        "IPython",
        "jupyter",
        "notebook",
        "PIL",
        "tkinter",
    ],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="AI-Diplomacy",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=True,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name="AI-Diplomacy",
)
