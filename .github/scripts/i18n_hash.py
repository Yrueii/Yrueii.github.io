#!/usr/bin/env python3
"""Stamp hash manifests for language YAML files.

Usage:
    python3 .github/scripts/i18n_hash.py stamp <file.yaml>
    python3 .github/scripts/i18n_hash.py check <file.yaml>
    python3 .github/scripts/i18n_hash.py auto

'stamp' hashes a YAML file while keeping its exact key structure, replacing
every value with the SHA-256 hex digest of that value. The result is written
to:

    .github/scripts/languages/<version>/<file stem>.yml

where <version> is the parent directory of the source file if it looks like
a version directory (v7, v8, ...), otherwise the file is written directly
into the languages directory.

Each manifest stores the repository commit it was calculated from under the
special `_commit` key.

Stamping the English source (a file named en.yaml) produces the manifest of
source hashes: languages/<version>/en.yml. This is the single source of
truth, constantly updated alongside en.yaml. Clients compare translations
against this file.

Stamping a translation file (e.g. zh_CN.yaml) additionally records, under
the special `_source` key, the source hash each key was translated from:

    - if a key's translated value changed since the previous stamp, the key
      is considered retranslated and its _source entry is updated to the
      current source hash;
    - if a key's translated value did not change, its old _source entry is
      kept, so the key stays outdated (falling back to English for clients)
      until a contributor updates it, no matter how many other keys change.

Clients compare _source[key] against languages/<version>/en.yml[key]: when
they match, the translated value is shown; otherwise it falls back to
English.

'check' compares a translation manifest against the source-of-truth
manifest and writes the outdated keys to a small YAML document:

    MlogDocs/Languages/stale/<version>/<stem>.yaml

containing the version, language, source name, and a `stale` list of
`{key, status, english}` entries (status is "outdated" or "missing", and
`english` is the current English value so clients can fall back to it
without loading en.yaml), plus a `removed` list for keys that no longer
exist in the English source.

    stale:
      - key: documentation
        status: outdated
        english: Documentation (v8)
    removed:
      - old.key.that.was.removed

`key` is a dotted key path, matching the `data-i18n` attributes used by the
site. Status is "outdated" when the translation exists but its source hash
no longer matches en.yml, and "missing" when the translation does not carry
the key at all. `removed` lists keys present in the translation manifest but
absent from the current English source.

The site (MlogDocs/script.js) fetches this report in loadLang for languages
other than English and applies it: outdated and missing keys fall back to
their `english` value, removed keys are dropped from the translation. A
missing report means the translation is up to date.

'auto' is used by the GitHub workflow. It stamps language YAML files that
have uncommitted changes or changed in the last commit, then runs 'check'
for every translation manifest. Language files are found under
MlogDocs/Languages/<version>/.

Only changed files are stamped, so re-running 'auto' without language edits
leaves every manifest byte-identical and the workflow has nothing to commit.
This matters because the workflow is triggered by pushes to MlogDocs/
Languages: stamping unchanged files would rewrite their _commit key and push
an empty commit on every run.

Lists are hashed into a mapping keyed by the SHA-256 of each item so that
every value in the manifest is a hash.
"""
import argparse
import hashlib
import os
import subprocess
import sys

import yaml

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(os.path.dirname(SCRIPT_DIR))
OUTPUT_DIR = os.path.join(SCRIPT_DIR, "languages")
STALE_DIR = os.path.join(REPO_ROOT, "MlogDocs", "Languages", "stale")
LANGUAGES_DIR = os.path.join(REPO_ROOT, "MlogDocs", "Languages")

COMMIT_KEY = "_commit"
SOURCE_KEY = "_source"
SOURCE_FILE = "en.yaml"


class IndentDumper(yaml.Dumper):
    def increase_indent(self, flow=False, indentless=False):
        return super().increase_indent(flow, False)


def sha256(value):
    """Calculate the SHA-256 hex digest of a scalar value."""
    if value is None:
        value = ""
    if not isinstance(value, str):
        value = str(value)
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def hash_structure(data):
    """Recursively replace every value with its SHA-256 hash."""
    if isinstance(data, dict):
        return {key: hash_structure(value) for key, value in data.items()}
    if isinstance(data, list):
        return {sha256(item): hash_structure(item) for item in data}
    return sha256(data)


def flatten_leaves(data, prefix=()):
    """Flatten raw data into {key path tuple: leaf hash}.

    Scalars hash to their SHA-256 digest; lists hash to a mapping keyed by
    each item's digest and are treated as a single atomic leaf.
    """
    flat = {}
    if isinstance(data, dict):
        for key, value in data.items():
            flat.update(flatten_leaves(value, prefix + (str(key),)))
        return flat
    return {prefix: hash_structure(data)}


def flatten_manifest(manifest, prefix=()):
    """Flatten an existing hash manifest back into {key path tuple: hash}."""
    flat = {}
    if isinstance(manifest, dict):
        for key, value in manifest.items():
            flat.update(flatten_manifest(value, prefix + (str(key),)))
        return flat
    return {prefix: manifest}


def flatten_raw(data, prefix=()):
    """Flatten raw YAML data into {key path tuple: raw leaf value}.
    Scalars are leaves; lists are treated as a single atomic leaf."""
    flat = {}
    if isinstance(data, dict):
        for key, value in data.items():
            flat.update(flatten_raw(value, prefix + (str(key),)))
    else:
        flat[prefix] = data
    return flat


def build_nested(data, leaf_map):
    """Rebuild a nested hash manifest from raw data, taking each leaf's
    value from leaf_map (keyed by key path tuple)."""
    def walk(value, prefix=()):
        if isinstance(value, dict):
            return {
                key: walk(item, prefix + (str(key),))
                for key, item in value.items()
            }
        return leaf_map[prefix]

    return walk(data)


def run_git(*args):
    """Run a git command in the repository root.
    Returns stripped stdout on success, None on failure."""
    result = subprocess.run(
        ["git", "-C", REPO_ROOT, *args],
        capture_output=True,
        text=True,
    )
    return result.stdout.strip() if result.returncode == 0 else None


def load_yaml(path):
    with open(path, "r", encoding="utf-8") as f:
        return yaml.safe_load(f)


def write_yaml(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        yaml.dump(
            data,
            f,
            Dumper=IndentDumper,
            default_flow_style=False,
            allow_unicode=True,
            sort_keys=False,
            indent=2,
        )


def output_path_for(source_path):
    """languages/<version dir if present>/<file stem>.yml"""
    source_path = os.path.abspath(source_path)
    stem, _ = os.path.splitext(os.path.basename(source_path))
    parent = os.path.basename(os.path.dirname(source_path))
    if parent.startswith("v") and parent[1:].isdigit():
        return os.path.join(OUTPUT_DIR, parent, f"{stem}.yml")
    return os.path.join(OUTPUT_DIR, f"{stem}.yml")


def stamp_source(source_path):
    """Stamp the English source: a plain manifest of source hashes."""
    head_commit = run_git("rev-parse", "HEAD") or ""
    manifest = {COMMIT_KEY: head_commit}
    manifest.update(hash_structure(load_yaml(source_path)))
    output_path = output_path_for(source_path)
    write_yaml(output_path, manifest)
    print(f"✓ Generated {output_path} (source of truth, stamped at {head_commit[:12] or 'unknown'})")
    return 0


def stamp_translation(translation_path):
    """Stamp a translation, tracking the source hash each key was
    translated from under _source."""
    translation_path = os.path.abspath(translation_path)
    source_path = os.path.join(os.path.dirname(translation_path), SOURCE_FILE)
    if not os.path.isfile(source_path):
        print(f"Error: no {SOURCE_FILE} source found next to {translation_path}", file=sys.stderr)
        return 1

    translation_data = load_yaml(translation_path)
    source_data = load_yaml(source_path)
    new_leaves = flatten_leaves(translation_data)
    source_leaves = flatten_leaves(source_data)

    output_path = output_path_for(translation_path)
    existing = load_yaml(output_path) if os.path.isfile(output_path) else None

    trans_hashes = {}
    src_hashes = {}
    retranslated = 0

    if existing is not None:
        body = {k: v for k, v in existing.items() if k not in (COMMIT_KEY, SOURCE_KEY)}
        old_trans = flatten_manifest(body)
        old_src = flatten_manifest(existing.get(SOURCE_KEY) or {})
        for path, new_hash in new_leaves.items():
            if old_trans.get(path) == new_hash:
                # untouched since the last stamp: keep its source reference,
                # even if other keys changed (stays outdated until updated)
                src = old_src.get(path)
                if src is None:
                    src = source_leaves.get(path, new_hash)
            else:
                # retranslated (or new key): trust the update
                src = source_leaves.get(path, new_hash)
                if path in old_trans:
                    retranslated += 1
            trans_hashes[path] = new_hash
            src_hashes[path] = src
    else:
        for path, new_hash in new_leaves.items():
            trans_hashes[path] = new_hash
            src_hashes[path] = source_leaves.get(path, new_hash)

    head_commit = run_git("rev-parse", "HEAD") or ""
    manifest = {COMMIT_KEY: head_commit}
    manifest.update(build_nested(translation_data, trans_hashes))
    manifest[SOURCE_KEY] = build_nested(
        source_data,
        {path: src_hashes.get(path, src_hash) for path, src_hash in source_leaves.items()},
    )

    write_yaml(output_path, manifest)
    note = f", {retranslated} key(s) retranslated" if retranslated else ""
    print(f"✓ Generated {output_path} (stamped at {head_commit[:12] or 'unknown'}{note})")
    return 0


def stamp_file(source_path):
    source_path = os.path.abspath(source_path)
    if not os.path.isfile(source_path):
        print(f"Error: file not found: {source_path}", file=sys.stderr)
        return 1
    if os.path.basename(source_path) == SOURCE_FILE:
        return stamp_source(source_path)
    return stamp_translation(source_path)


def cmd_stamp(args):
    return stamp_file(args.path)


def check_translation(translation_path):
    """Compare a translation manifest against the source of truth and write
    a YAML report of outdated keys."""
    translation_path = os.path.abspath(translation_path)
    source_path = os.path.join(os.path.dirname(translation_path), SOURCE_FILE)
    if not os.path.isfile(source_path):
        print(f"Error: no {SOURCE_FILE} source found next to {translation_path}", file=sys.stderr)
        return 1
    if not os.path.isfile(translation_path):
        print(f"Error: file not found: {translation_path}", file=sys.stderr)
        return 1

    output_path = output_path_for(translation_path)
    truth_path = output_path_for(source_path)
    for required, name in ((output_path, "translation manifest"),
                           (truth_path, "source manifest")):
        if not os.path.isfile(required):
            print(
                f"Error: {name} not found: {required} (run stamp first)",
                file=sys.stderr,
            )
            return 1

    manifest = load_yaml(output_path) or {}
    truth = load_yaml(truth_path) or {}

    truth_leaves = flatten_manifest(
        {k: v for k, v in truth.items() if k != COMMIT_KEY}
    )
    source_leaves = flatten_manifest(manifest.get(SOURCE_KEY) or {})
    translation_leaves = flatten_manifest(
        {k: v for k, v in manifest.items() if k not in (COMMIT_KEY, SOURCE_KEY)}
    )

    stale = {
        path: truth_hash
        for path, truth_hash in truth_leaves.items()
        if source_leaves.get(path) != truth_hash
    }
    # every source key that the translation does not carry at all
    missing = {
        path for path in truth_leaves if path not in translation_leaves
    }
    removed = sorted(
        path for path in source_leaves if path not in truth_leaves
    )

    parent = os.path.basename(os.path.dirname(translation_path))
    stem, _ = os.path.splitext(os.path.basename(translation_path))
    report_path = os.path.join(STALE_DIR, parent, f"{stem}.yaml")

    report_paths = sorted(set(stale) | missing)

    if not report_paths and not removed:
        if os.path.isfile(report_path):
            os.remove(report_path)
            print(f"✓ All keys up to date, removed {report_path}")
        else:
            print(f"✓ All keys up to date ({parent}/{stem})")
        return 0

    raw_english = flatten_raw(load_yaml(source_path))

    report = {
        "version": parent,
        "language": stem,
        "source": SOURCE_FILE,
        "stale": [
            {
                "key": ".".join(path),
                "status": "missing" if path in missing else "outdated",
                "english": raw_english.get(path),
            }
            for path in report_paths
        ],
        "removed": [".".join(path) for path in removed],
    }

    write_yaml(report_path, report)

    print(
        f"✓ {len(report_paths)} outdated key(s) "
        f"({len(missing)} missing, {len(removed)} removed) written to {report_path}"
    )
    return 0


def cmd_check(args):
    return check_translation(args.path)


def changed_language_files():
    """Return language YAML files with uncommitted changes."""
    rel = os.path.relpath(LANGUAGES_DIR, REPO_ROOT).replace(os.sep, "/")
    files = set()
    out = run_git("status", "--porcelain", "--", rel)
    if not out:
        return files
    for line in out.splitlines():
        # porcelain: " M path", "MM path", "A  path", "?? path"
        path = line.split(None, 1)[-1].strip()
        if path.endswith(".yaml") and "/stale/" not in path:
            files.add(os.path.join(REPO_ROOT, path))
    return {f for f in files if os.path.isfile(f)}


def commit_changed_language_files():
    """Return language YAML files changed in the last commit (HEAD).
    In CI the checkout is usually detached at HEAD with a clean worktree,
    so diffing HEAD~1 is the reliable way to detect what the last push
    changed."""
    rel = os.path.relpath(LANGUAGES_DIR, REPO_ROOT).replace(os.sep, "/")
    files = set()
    out = run_git("diff", "--name-only", "HEAD~1", "HEAD", "--", rel)
    if not out:
        return files
    for line in out.splitlines():
        path = os.path.join(REPO_ROOT, line.strip())
        if path.endswith(".yaml") and os.path.isfile(path):
            files.add(path)
    return files


def cmd_auto(_args):
    """Stamp changed language files, then check every translation."""
    ok = True

    if not os.path.isdir(LANGUAGES_DIR):
        print("Error: Languages directory not found", file=sys.stderr)
        return 1

    # dirty tree: uncommitted changes; clean CI checkout: what the last
    # commit (HEAD) changed.
    changed = set(commit_changed_language_files())
    changed |= changed_language_files()

    if not changed:
        print("✓ No language files changed, nothing to stamp")
    else:
        print(f"Language files to stamp: {len(changed)}")
        # stamp en.yaml first, then translations of the same version
        for path in sorted(f for f in changed if os.path.basename(f) == SOURCE_FILE):
            stamp_source(path)
        for path in sorted(f for f in changed if os.path.basename(f) != SOURCE_FILE):
            stamp_file(path)

    # check every translation that has a manifest
    if os.path.isdir(OUTPUT_DIR):
        for version_dir in sorted(os.listdir(OUTPUT_DIR)):
            manifest_dir = os.path.join(OUTPUT_DIR, version_dir)
            if not os.path.isdir(manifest_dir):
                continue
            version_dir_path = os.path.join(LANGUAGES_DIR, version_dir)
            if not os.path.isdir(version_dir_path):
                continue
            for name in sorted(os.listdir(manifest_dir)):
                if not name.endswith(".yml") or name == "en.yml":
                    continue
                stem, _ = os.path.splitext(name)
                translation = os.path.join(version_dir_path, f"{stem}.yaml")
                if os.path.isfile(translation):
                    if check_translation(translation) != 0:
                        ok = False

    return 0 if ok else 1


def main():
    parser = argparse.ArgumentParser(
        description="Stamp hash manifests of language YAML files."
    )
    subparsers = parser.add_subparsers(dest="operation", required=True)

    stamp_parser = subparsers.add_parser(
        "stamp",
        help="Write the hash manifest of a YAML file",
    )
    stamp_parser.add_argument("path", help="Path to the source .yaml file")
    stamp_parser.set_defaults(func=cmd_stamp)

    check_parser = subparsers.add_parser(
        "check",
        help="Write a report of outdated translation keys to MlogDocs/Languages/stale/",
    )
    check_parser.add_argument("path", help="Path to the translation .yaml file")
    check_parser.set_defaults(func=cmd_check)

    auto_parser = subparsers.add_parser(
        "auto",
        help="Stamp changed language files and check all translations (for CI)",
    )
    auto_parser.set_defaults(func=cmd_auto)

    args = parser.parse_args()
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
