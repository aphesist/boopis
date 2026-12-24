pub const DESCRIBE: &str = "hx.describe";
pub const TXN_VALIDATE: &str = "txn.validate";
pub const TXN_APPLY: &str = "txn.apply";
pub const TXN_RESTORE: &str = "txn.restore";
pub const TXN_DISCARD: &str = "txn.discard";
pub const TXN_RECOVER: &str = "txn.recover";
pub const PACK_SEARCH: &str = "pack.search";
pub const PACK_READ: &str = "pack.read";
pub const PACK_SYMBOL: &str = "pack.symbol";
pub const PACK_OUTLINE: &str = "pack.outline";
pub const PACK_STATUS: &str = "pack.status";
pub const PACK_BUNDLE: &str = "pack.bundle";
pub const REDACT_APPLY: &str = "redact.apply";
pub const CANCEL_REQUEST: &str = "$/cancelRequest";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Namespace {
    Hx,
    Txn,
    Pack,
    Sandbox,
    Redact,
    Mods,
}

impl Namespace {
    #[must_use]
    pub fn prefix(self) -> &'static str {
        match self {
            Namespace::Hx => "hx",
            Namespace::Txn => "txn",
            Namespace::Pack => "pack",
            Namespace::Sandbox => "sandbox",
            Namespace::Redact => "redact",
            Namespace::Mods => "mods",
        }
    }

    #[must_use]
    pub fn owns(self, method: &str) -> bool {
        method
            .strip_prefix(self.prefix())
            .and_then(|rest| rest.strip_prefix('.'))
            .is_some_and(|verb| !verb.is_empty())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ownership_needs_the_dot_and_a_verb() {
        assert!(Namespace::Txn.owns("txn.apply"));
        assert!(!Namespace::Txn.owns("txn."));
        assert!(!Namespace::Txn.owns("txnapply"));
        assert!(!Namespace::Pack.owns("txn.apply"));
        assert!(Namespace::Sandbox.owns("sandbox.run"));
        assert!(Namespace::Redact.owns("redact.apply"));
        assert!(!Namespace::Pack.owns("redact.apply"));
    }
}
