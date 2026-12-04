"""Rebuild the campus navigation library with a local C17 compiler."""

import os
import platform
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path


ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "c" / "navigation.c"
NATIVE = ROOT / "native"


def windows_compiler_environment():
    if shutil.which("cl.exe"):
        return os.environ.copy()
    installer = Path(os.environ.get("ProgramFiles(x86)", "C:/Program Files (x86)"))
    finder = installer / "Microsoft Visual Studio" / "Installer" / "vswhere.exe"
    if not finder.is_file():
        return None
    result = subprocess.check_output(
        [finder, "-latest", "-products", "*", "-requires",
         "Microsoft.VisualStudio.Component.VC.Tools.x86.x64", "-property",
         "installationPath", "-utf8"], encoding="utf-8-sig",
    ).strip()
    if not result:
        return None
    setup = Path(result) / "VC" / "Auxiliary" / "Build" / "vcvars64.bat"
    command = f'call "{setup}" >nul && set'
    block = subprocess.check_output(
        f'cmd.exe /d /u /s /c "{command}"', encoding="utf-16-le",
    )
    return dict(line.split("=", 1) for line in block.splitlines() if "=" in line and not line.startswith("="))


def main():
    windows = os.name == "nt"
    mac = sys.platform == "darwin"
    filename = "navigation.dll" if windows else ("libnavigation.dylib" if mac else "libnavigation.so")
    env = windows_compiler_environment() if windows else None
    if windows and platform.machine().upper() not in {"AMD64", "X86_64"}:
        raise SystemExit("随包 Windows 版本使用 x64 架构。")
    NATIVE.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=NATIVE) as temp:
        if env is not None:
            compiler = shutil.which("cl.exe", path=next(v for k, v in env.items() if k.upper() == "PATH"))
            command = [compiler, "/nologo", "/TC", "/std:c17", "/utf-8", "/W4",
                       "/O2", "/MT", "/LD", str(SOURCE), "/link", f"/OUT:{filename}"]
        else:
            compiler = shutil.which("gcc") or shutil.which("clang")
            if not compiler:
                raise SystemExit("请安装支持 C17 的编译器（MSVC、GCC 或 Clang）。")
            flags = [] if windows else ["-fPIC"]
            if windows and Path(compiler).stem.lower() == "gcc":
                flags.append("-static-libgcc")
            command = [compiler, "-std=c17", "-O2", "-Wall", "-Wextra", *flags,
                       "-dynamiclib" if mac else "-shared", str(SOURCE), "-o", filename]
            if not windows:
                command.append("-lm")
        subprocess.run(command, cwd=temp, env=env, check=True)
        # Stage in the destination directory so the DLL inherits its ordinary read permissions.
        with tempfile.NamedTemporaryFile(dir=NATIVE, suffix=".tmp", delete=False) as output:
            staged = Path(output.name)
        try:
            shutil.copyfile(Path(temp) / filename, staged)
            shutil.copymode(Path(temp) / filename, staged)
            os.replace(staged, NATIVE / filename)
        finally:
            staged.unlink(missing_ok=True)
    print(f"Built {NATIVE / filename}")


if __name__ == "__main__":
    main()
