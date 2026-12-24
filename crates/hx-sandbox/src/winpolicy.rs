use std::ffi::OsString;
use std::fmt::Write as _;
use std::path::{Path, PathBuf};

use crate::normalize::ResolvedPolicy;
use crate::policy::NetworkPolicy;

pub(crate) mod mask {
    pub const READ_EXECUTE: u32 = 0x0012_00A9;
    pub const MODIFY: u32 = 0x0013_01FF;
    #[cfg(test)]
    pub const ACL_CONTROL: u32 = 0x0004_0000 | 0x0008_0000;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Right {
    ReadExecute,
    Modify,
}

impl Right {
    pub(crate) fn mask(self) -> u32 {
        match self {
            Right::ReadExecute => mask::READ_EXECUTE,
            Right::Modify => mask::MODIFY,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct AclGrant {
    pub path: PathBuf,
    pub right: Right,
    pub inherit: bool,
}

pub(crate) fn acl_grants(policy: &ResolvedPolicy) -> Vec<AclGrant> {
    let make = |grants: &[crate::normalize::ResolvedPath], right| {
        grants
            .iter()
            .map(|g| AclGrant {
                path: g.path.clone(),
                right,
                inherit: g.is_dir,
            })
            .collect::<Vec<_>>()
    };
    let mut out = make(&policy.ro, Right::ReadExecute);
    out.extend(make(&policy.rw, Right::Modify));
    out
}

pub(crate) mod capability_sid {
    pub const INTERNET_CLIENT: &str = "S-1-15-3-1";
    pub const INTERNET_CLIENT_SERVER: &str = "S-1-15-3-2";
    pub const PRIVATE_NETWORK: &str = "S-1-15-3-3";
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct NetworkPlan {
    pub capabilities: Vec<&'static str>,
    pub loopback_exempt: bool,
}

pub(crate) fn network_plan(network: &NetworkPolicy) -> Result<NetworkPlan, &'static str> {
    use capability_sid::{INTERNET_CLIENT, INTERNET_CLIENT_SERVER, PRIVATE_NETWORK};
    match network {
        NetworkPolicy::Off => Ok(NetworkPlan {
            capabilities: vec![],
            loopback_exempt: false,
        }),
        NetworkPolicy::Loopback => Ok(NetworkPlan {
            capabilities: vec![],
            loopback_exempt: true,
        }),
        NetworkPolicy::On => Ok(NetworkPlan {
            capabilities: vec![INTERNET_CLIENT, INTERNET_CLIENT_SERVER, PRIVATE_NETWORK],
            loopback_exempt: false,
        }),
        NetworkPolicy::Allowlist(_) => Err(
            "Windows has no per-host filter for an AppContainer; that needs an egress proxy outside hx-sandbox",
        ),
    }
}

pub(crate) fn quote_arg(arg: &str) -> String {
    let plain = !arg.is_empty() && !arg.contains([' ', '\t', '\n', '\u{b}', '"']);
    if plain {
        return arg.to_owned();
    }
    let mut out = String::with_capacity(arg.len() + 2);
    out.push('"');
    let mut backslashes = 0usize;
    for c in arg.chars() {
        match c {
            '\\' => backslashes += 1,
            '"' => {
                out.extend(std::iter::repeat_n('\\', backslashes * 2 + 1));
                out.push('"');
                backslashes = 0;
            }
            _ => {
                out.extend(std::iter::repeat_n('\\', backslashes));
                out.push(c);
                backslashes = 0;
            }
        }
    }
    out.extend(std::iter::repeat_n('\\', backslashes * 2));
    out.push('"');
    out
}

// HAZARD: cmd.exe parses the arguments of .bat and .cmd files again, so quoting does not keep one argument whole.
const PROGRAM_EXTENSIONS: &[&str] = &["exe", "com"];

pub(crate) fn program_file_names(name: &str) -> Result<Vec<String>, String> {
    let has = |file: &str, extensions: &[&str]| {
        Path::new(file)
            .extension()
            .is_some_and(|given| extensions.iter().any(|ext| given.eq_ignore_ascii_case(ext)))
    };
    if Path::new(name).extension().is_none() {
        Ok(PROGRAM_EXTENSIONS
            .iter()
            .map(|ext| format!("{name}.{ext}"))
            .collect())
    } else if has(name, PROGRAM_EXTENSIONS) {
        Ok(vec![name.to_owned()])
    } else if has(name.trim_end_matches(['.', ' ']), &["bat", "cmd"]) {
        Err(format!(
            "{name} cannot be run: the sandbox does not run .bat or .cmd files, because cmd.exe parses their arguments again; name an .exe or .com program"
        ))
    } else {
        Err(format!(
            "{name} cannot be run: on Windows the sandbox runs only .exe and .com files"
        ))
    }
}

pub(crate) fn check_program_path(argv0: &str) -> Result<(), String> {
    let path = argv0.strip_prefix(r"\\?\").unwrap_or(argv0);
    let has_drive = matches!(path.as_bytes(), [letter, b':', ..] if letter.is_ascii_alphabetic());
    let rest = if has_drive { &path[2..] } else { path };
    if rest.contains(':') {
        return Err(format!(
            "{argv0} cannot be run: a colon in a program's name is allowed only after the drive letter"
        ));
    }
    if has_drive && !rest.starts_with(['\\', '/']) {
        return Err(format!(
            r"{argv0} cannot be run: a drive letter in a program's name must be followed by the whole path, as in C:\dir\prog.exe"
        ));
    }
    Ok(())
}

pub(crate) fn command_line(program: &str, args: &[String]) -> Result<String, &'static str> {
    if program.contains('\0') || args.iter().any(|a| a.contains('\0')) {
        return Err("an argument contains NUL");
    }
    let mut line = quote_arg(program);
    for arg in args {
        line.push(' ');
        line.push_str(&quote_arg(arg));
    }
    Ok(line)
}

fn utf16(s: &std::ffi::OsStr) -> Vec<u16> {
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        s.encode_wide().collect()
    }
    #[cfg(not(windows))]
    {
        s.to_string_lossy().encode_utf16().collect()
    }
}

pub(crate) fn env_block(env: &[(OsString, OsString)]) -> Vec<u16> {
    let mut entries: Vec<(String, Vec<u16>)> = env
        .iter()
        .map(|(name, value)| {
            let mut unit = utf16(name);
            unit.push(u16::from(b'='));
            unit.extend(utf16(value));
            (name.to_string_lossy().to_uppercase(), unit)
        })
        .collect();
    entries.sort_by(|a, b| a.0.cmp(&b.0));
    let mut block = Vec::new();
    for (_, unit) in entries {
        block.extend(unit);
        block.push(0);
    }
    if block.is_empty() {
        block.push(0);
    }
    block.push(0);
    block
}

pub(crate) fn container_name(random: [u8; 16]) -> String {
    let mut name = String::from("hx-sandbox.");
    for byte in random {
        let _ = write!(name, "{byte:02x}");
    }
    name
}

pub(crate) const JOB_UI_LIMITS: u32 = 0x0000_0001
    | 0x0000_0002
    | 0x0000_0004
    | 0x0000_0008
    | 0x0000_0010
    | 0x0000_0020
    | 0x0000_0040
    | 0x0000_0080;

#[cfg(test)]
mod tests;

#[cfg(all(test, windows))]
mod header_checks {
    use super::mask;
    use windows_sys::Win32::Storage::FileSystem as fs;

    #[test]
    fn masks_match_winnt() {
        assert_eq!(
            mask::READ_EXECUTE,
            fs::FILE_GENERIC_READ | fs::FILE_GENERIC_EXECUTE
        );
        assert_eq!(
            mask::MODIFY,
            fs::FILE_GENERIC_READ
                | fs::FILE_GENERIC_WRITE
                | fs::FILE_GENERIC_EXECUTE
                | fs::DELETE
                | fs::FILE_DELETE_CHILD
        );
        assert_eq!(mask::ACL_CONTROL, fs::WRITE_DAC | fs::WRITE_OWNER);
    }
}
