#!/usr/bin/env python3
import argparse
import json
import os
import shlex
from pathlib import Path

DROP_PREFIXES = (
    "-fstack-protector",
    "-fPIC",
    "-fno-canonical-system-headers",
    "-Wno-builtin-macro-redefined",
    "-frandom-seed=",
    "-ffunction-sections",
    "-fdata-sections",
    "-g",
    "-msse",
    "-mavx",
    "-maes",
    "-mfma",
    "-mfpu=",
)
DROP_EXACT = {
    "-MD",
    "-MF",
    "-fno-omit-frame-pointer",
    "-U_FORTIFY_SOURCE",
}


def keep_flag(flag: str) -> bool:
    if flag in DROP_EXACT:
        return False
    return not flag.startswith(DROP_PREFIXES)


def filtered_args(arguments: list[str]) -> list[str]:
    out: list[str] = []
    skip_next = False
    for index, flag in enumerate(arguments[1:], start=1):
        if skip_next:
            skip_next = False
            continue
        if flag in {"-MF", "-o"}:
            skip_next = flag == "-MF"
            if flag == "-o":
                break
            continue
        if flag == "-c":
            break
        if keep_flag(flag):
            out.append(flag)
    return out


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--aquery", required=True)
    parser.add_argument("--execroot", required=True)
    parser.add_argument("--shim-dir", required=True)
    parser.add_argument("--wrapper", required=True)
    parser.add_argument("--build-dir", required=True)
    parser.add_argument("--dist-dir", required=True)
    args = parser.parse_args()

    with open(args.aquery, encoding="utf-8") as handle:
        payload = json.load(handle)

    build_dir = Path(args.build_dir)
    dist_dir = Path(args.dist_dir)
    build_dir.mkdir(parents=True, exist_ok=True)
    dist_dir.mkdir(parents=True, exist_ok=True)

    objects: list[str] = []
    rules: list[str] = []
    seen_sources: set[str] = set()
    wrapper_flags: list[str] | None = None

    for action in payload["actions"]:
        arguments = action.get("arguments") or []
        if "-c" not in arguments or "-o" not in arguments:
            continue
        source = arguments[arguments.index("-c") + 1]
        output = arguments[arguments.index("-o") + 1]
        if not output.endswith(".pic.o"):
            continue
        if source in seen_sources:
            continue
        seen_sources.add(source)
        flags = filtered_args(arguments)
        if wrapper_flags is None and source.endswith("engine/engine_converter.cc"):
            wrapper_flags = flags
        object_path = build_dir / (source.replace("/", "_") + ".o")
        objects.append(str(object_path))
        compiler = "emcc" if source.endswith(".c") else "em++"
        command = " ".join(
            shlex.quote(part)
            for part in [compiler, f"-I{args.shim_dir}", *flags, "-DNDEBUG", "-O2", "-c", source, "-o", str(object_path)]
        )
        rules.append(
            f"build {object_path}: compile {source}\n  command = {command}\n"
        )

    if wrapper_flags is None:
        raise SystemExit("engine_converter.cc compile action was not found")

    wrapper_object = build_dir / "mozkey_wasm.o"
    wrapper_command = " ".join(
        shlex.quote(part)
        for part in [
            "em++",
            f"-I{args.shim_dir}",
            *wrapper_flags,
            "-DNDEBUG",
            "-O2",
            "-c",
            args.wrapper,
            "-o",
            str(wrapper_object),
        ]
    )
    rules.append(
        f"build {wrapper_object}: compile {args.wrapper}\n  command = {wrapper_command}\n"
    )
    objects.append(str(wrapper_object))

    js_out = dist_dir / "mozkey_core.js"
    link = " ".join(
        shlex.quote(part)
        for part in [
            "em++",
            *objects,
            "-O2",
            "-DNDEBUG",
            "-sMODULARIZE=1",
            "-sEXPORT_ES6=1",
            "-sEXPORT_NAME=createMozkeyModule",
            "-sENVIRONMENT=web,worker,node",
            "-sALLOW_MEMORY_GROWTH=1",
            "-sFILESYSTEM=1",
            "-sFORCE_FILESYSTEM=1",
            "-sEXPORTED_RUNTIME_METHODS=FS,UTF8ToString,HEAPU8",
            "-sEXPORTED_FUNCTIONS=_mozkey_init,_mozkey_convert,_mozkey_commit,_mozkey_export_profile,_mozkey_import_profile_file,_mozkey_reload,_mozkey_user_dict_replace,_malloc,_free",
            "--no-entry",
            "-o",
            str(js_out),
        ]
    )
    rules.append(f"build {js_out}: link {' '.join(objects)}\n  command = {link}\n")
    rules.append(f"build all: phony {js_out}\n")
    rules.append("default all\n")

    ninja_path = build_dir / "build.ninja"
    ninja_path.write_text(
        "rule compile\n  command = $command\n  description = compile\n\n"
        "rule link\n  command = $command\n  description = link\n\n"
        + "\n".join(rules),
        encoding="utf-8",
    )
    print(f"wrote {ninja_path} with {len(objects)} objects")
    os.chdir(args.execroot)


if __name__ == "__main__":
    main()
