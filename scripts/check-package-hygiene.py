#!/usr/bin/env python3

"""
Smilodon npm package hygiene guard.

Run after building all publishable packages.

No packages are published.
No lifecycle scripts are executed by this guard.
"""

import fnmatch
import json
import os
import re
import subprocess
import sys

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

EXPECTED = {
    "@smilodon/core",
    "@smilodon/react",
    "@smilodon/react-native",
    "@smilodon/vue",
    "@smilodon/angular",
    "@smilodon/solid",
    "@smilodon/svelte",
    "@smilodon/vanilla",
    "@smilodon/data-hub",
    "@smilodon/data-hub-react",
    "@smilodon/data-hub-vanilla",
}

FORBIDDEN_DIRECTORIES = {
    ".git",
    ".github",
    ".cache",
    ".turbo",
    ".venv",
    "node_modules",
    "__pycache__",
    "__tests__",
    "__mocks__",
    "tests",
    "test-results",
    "playwright-report",
    "coverage",
    ".nyc_output",
    "benchmarks",
    "playground",
    "docs-site",
}

FORBIDDEN_SUFFIXES = (
    ".log",
    ".tmp",
    ".bak",
    ".swp",
    ".swo",
    ".pyc",
    ".pyo",
    ".tgz",
    ".tsbuildinfo",
)

def forbidden(path):

    parts = Path(path).parts
    name = Path(path).name

    if any(
        p in FORBIDDEN_DIRECTORIES
        or p.startswith(".venv-")
        for p in parts
    ):
        return True

    if name.endswith(FORBIDDEN_SUFFIXES):
        return True

    if name in {
        ".DS_Store",
        "Thumbs.db",
        "Desktop.ini",
        ".npmrc",
        ".yarnrc.yml",
        ".pnp.cjs",
        ".pnp.loader.mjs",
    }:
        return True

    if name == ".env" or name.startswith(".env."):
        return True

    if re.search(
        r"\.(test|spec|bench)\.[^.]+$",
        name
    ):
        return True

    return False

def entrypoints(package):

    targets = set()

    def collect(value):

        if isinstance(value, str):

            if value.startswith("./"):
                targets.add(value[2:])

        elif isinstance(value, dict):

            for child in value.values():
                collect(child)

        elif isinstance(value, list):

            for child in value:
                collect(child)

    for field in [
        "main",
        "module",
        "types",
        "typings",
        "svelte",
        "react-native",
        "browser",
        "style",
        "unpkg",
        "jsdelivr",
        "source",
        "es2015",
        "es2020",
        "esm2022",
        "fesm2022",
    ]:

        value = package.get(field)

        if isinstance(value, str):
            targets.add(
                value.removeprefix("./")
            )

        else:
            collect(value)

    collect(package.get("exports"))
    collect(package.get("imports"))

    bins = package.get("bin")

    if isinstance(bins, str):
        targets.add(bins.removeprefix("./"))

    elif isinstance(bins, dict):
        for value in bins.values():
            if isinstance(value, str):
                targets.add(value.removeprefix("./"))

    return targets

def missing_targets(targets, files):

    missing = []

    for target in sorted(targets):

        if "*" in target:

            if not any(
                fnmatch.fnmatch(path, target)
                for path in files
            ):
                missing.append(target)

        elif target not in files:
            missing.append(target)

    return missing

def inspect_package(directory):

    manifest = json.loads(
        (directory / "package.json").read_text()
    )

    name = manifest["name"]

    if manifest.get("private"):
        return None

    env = dict(os.environ)

    env.pop("NODE_OPTIONS", None)
    env.pop("NODE_PATH", None)

    env["npm_config_workspaces"] = "false"

    command = [
        "npm",
        "pack",
        "--dry-run",
        "--json",
        "--ignore-scripts",
        "--workspaces=false",
    ]

    result = subprocess.run(
        command,
        cwd=directory,
        env=env,
        text=True,
        capture_output=True,
        timeout=180,
    )

    if result.returncode:
        raise RuntimeError(
            result.stderr or result.stdout
        )

    pack = json.loads(result.stdout)[0]

    files = {
        file["path"]
        for file in pack["files"]
    }

    unexpected = sorted(
        file for file in files
        if forbidden(file)
    )

    missing = missing_targets(
        entrypoints(manifest),
        files,
    )

    errors = []

    allowlist = manifest.get("files")

    if (
        not isinstance(allowlist, list)
        or not allowlist
    ):
        errors.append(
            "Missing explicit package files allowlist"
        )

    if unexpected:
        errors.append(
            "Forbidden files: " + ", ".join(unexpected)
        )

    if missing:
        errors.append(
            "Missing entrypoints: " + ", ".join(missing)
        )

    if "package.json" not in files:
        errors.append("Missing package.json")

    if not any(
        "/" not in file
        and file.lower().startswith("readme")
        for file in files
    ):
        errors.append("Missing package README")

    return {
        "name": name,
        "version": manifest.get("version"),
        "files": len(files),
        "packedBytes": pack.get("size", 0),
        "unpackedBytes": pack.get(
            "unpackedSize", 0
        ),
        "payload": sorted(files),
        "allowlist": allowlist,
        "forbiddenFiles": unexpected,
        "missingEntrypoints": missing,
        "errors": errors,
        "status": "FAILED" if errors else "PASS",
    }

def main():

    results = []
    errors = []
    seen = set()

    for manifest in sorted(
        (ROOT / "packages").glob("*/package.json")
    ):

        try:

            result = inspect_package(
                manifest.parent
            )

            if result is None:
                continue

            results.append(result)

            name = result["name"]
            seen.add(name)

            print(
                f'[{result["status"]}] '
                f'{name:30} '
                f'{result["files"]:4} files '
                f'{result["packedBytes"] / 1024:9.2f} KiB'
            )

            for error in result["errors"]:
                errors.append(name + ": " + error)
                print("  ERROR:", error)

        except Exception as error:

            errors.append(
                str(manifest) + ": " + str(error)
            )

            print(
                "[FAILED]",
                manifest.parent.name,
                error
            )

    missing_packages = EXPECTED - seen

    if missing_packages:
        errors.append(
            "Missing expected packages: "
            + ", ".join(sorted(missing_packages))
        )

    root_manifest = json.loads(
        (ROOT / "package.json").read_text()
    )

    if not root_manifest.get("private"):
        errors.append(
            "Root package must be private"
        )

    report = {
        "packages": results,
        "errors": errors,
        "packagesChecked": len(results),
        "packagesPassed": sum(
            r["status"] == "PASS"
            for r in results
        ),
        "packedBytesTotal": sum(
            r["packedBytes"]
            for r in results
        )
    }

    directory = ROOT / ".smilodon-audit"
    directory.mkdir(exist_ok=True)

    output = directory / "package-hygiene.json"

    output.write_text(
        json.dumps(report, indent=2) + "\n"
    )

    print()
    print("REPORT:", output)
    print("PACKAGES_CHECKED=", len(results))
    print("PACKAGES_PASSED=", report["packagesPassed"])
    print("ERROR_COUNT=", len(errors))

    if errors:

        print("PACKAGE_HYGIENE=FAILED")

        for error in errors:
            print("[ERROR]", error)

        return 1

    print("PACKAGE_HYGIENE=PASS")

    return 0

if __name__ == "__main__":
    sys.exit(main())
