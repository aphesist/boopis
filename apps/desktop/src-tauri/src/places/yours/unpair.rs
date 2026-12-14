//! The command that takes this computer's key out of a lent computer, one per system: it runs there over the pinned ssh, and its
//! exit status says whether the key is out (`0`), not whether the other computer was asked.

use super::super::lend::keys;
use crate::places::b64;

/// What ssh says when the computer no longer lets this key in: its own person took the key out already.
pub(in crate::places) const KEY_REFUSED: &str = "(publickey";

/// The remote command that removes the key `tag` for a lent computer of system `os` (`mac`, `linux` or `windows`); `None` for a
/// tag that is not what boopis writes.
pub(in crate::places) fn command(os: &str, tag: &str) -> Option<String> {
    if tag.is_empty() || !tag.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    Some(if os == "windows" {
        windows(tag)
    } else {
        unix(tag)
    })
}

/// POSIX `sh`: the file is rewritten in place (its mode and owner stay), and the line goes whether it ends in a newline, a CRLF or
/// nothing. `grep -v` exits 1 when it keeps no line (the key was the only one), which is a file now empty and not a failure.
fn unix(tag: &str) -> String {
    format!(
        "f=\"$HOME/.ssh/authorized_keys\"; [ -f \"$f\" ] || exit 0; t=$(mktemp \"$f.XXXXXX\") || exit 1; \
         grep -v ' {}{tag}[[:space:]]*$' \"$f\" > \"$t\"; [ $? -le 1 ] || {{ rm -f \"$t\"; exit 1; }}; \
         cat \"$t\" > \"$f\"; r=$?; rm -f \"$t\"; exit $r",
        keys::MARK
    )
}

/// The script PowerShell runs for a Windows computer: the user's own file and the administrators' file, each read by lines (CRLF
/// or LF) and written back only where the key's line was. A file it cannot read is not one the key is in.
fn script(tag: &str) -> String {
    format!(
        "$ErrorActionPreference = 'Stop'; $bad = $false; \
         foreach ($f in @((Join-Path $env:USERPROFILE '.ssh\\authorized_keys'), (Join-Path $env:ProgramData 'ssh\\administrators_authorized_keys'))) {{ \
         try {{ $all = [IO.File]::ReadAllLines($f) }} catch {{ continue }}; \
         $keep = @($all | Where-Object {{ -not $_.TrimEnd().EndsWith(' {}{tag}') }}); \
         if ($keep.Count -ne $all.Count) {{ try {{ [IO.File]::WriteAllLines($f, [string[]]$keep) }} catch {{ $bad = $true }} }} }}; \
         if ($bad) {{ exit 1 }}",
        keys::MARK
    )
}

/// `powershell -EncodedCommand`: the script is UTF-16 in base64, so no shell on the way (`cmd.exe` or PowerShell) reads a quote.
fn windows(tag: &str) -> String {
    let utf16: Vec<u8> = script(tag)
        .encode_utf16()
        .flat_map(u16::to_le_bytes)
        .collect();
    format!(
        "powershell -NoProfile -NonInteractive -EncodedCommand {}",
        b64::encode(&utf16)
    )
}

/// The script inside a Windows command, for the tests to read.
#[cfg(test)]
pub(in crate::places) fn decoded(command: &str) -> Option<String> {
    let b = b64::decode(command.rsplit(' ').next()?)?;
    let units: Vec<u16> = b
        .chunks_exact(2)
        .map(|c| u16::from_le_bytes([c[0], c[1]]))
        .collect();
    String::from_utf16(&units).ok()
}
