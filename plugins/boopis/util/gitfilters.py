from __future__ import annotations

QUERY = ("config", "--name-only", "--get-regexp", r"^filter\.")


def switched_off(listed: str) -> list[str]:
    names: dict[str, None] = {}
    for line in listed.splitlines():
        rest = line.removeprefix("filter.") if line.startswith("filter.") else None
        if rest is None or "." not in rest:
            continue
        names[rest.rsplit(".", 1)[0]] = None
    config: list[str] = []
    for name in names:
        if any(c in name for c in "=\n\0"):
            raise ValueError(f"cannot switch off the git filter {name!r}")
        for key in ("clean=", "smudge=", "process=", "required=false"):
            config += ["-c", f"filter.{name}.{key}"]
    return config
