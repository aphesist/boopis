from __future__ import annotations

RPC_METHODS: tuple[str, ...] = (
    "store.prepare",
    "store.confirm",
    "store.uninstall",
    "store.diff",
    "store.rollback",
    "store.set_enabled",
    "store.list",
    "store.repair",
    "store.removed.set",
    "store.policy.get",
    "store.policy.set",
)
CAPABILITY = "store-v1"
