//! `boopis team check|apply|export`: a whole team as one YAML file (`docs/CLI.md`).
//!
//! The command reads the file, asks the backend what is there, plans (`team::plan`, pure), prints the plan, and with `apply`
//! runs it. Exit codes: 0 done (or nothing to do), 1 a problem in the plan or an action that failed, 2 a usage mistake.

use std::io::Write;
use std::path::Path;

use serde_json::json;

use super::args::{Args, Kind};
use crate::team::apply::{self, Backend};
use crate::team::export;
use crate::team::held::{self, Progress};
use crate::team::plan::Action;
use crate::team::plan::{self, Plan};
use crate::team::spec::Team;

/// What the command works with.
pub struct Ctx<'a> {
    /// What is read and changed.
    pub backend: &'a dyn Backend,
    /// Standard output.
    pub out: &'a mut dyn Write,
    /// Standard error.
    pub err: &'a mut dyn Write,
    /// Standard input (for `-`).
    pub stdin: &'a dyn Fn() -> std::io::Result<String>,
    /// Why the caller is a bot's process (`boopis_peer::this_process_is_a_bot`), `None` for the owner's own (B47, H5).
    pub bot_caller: Option<&'static str>,
    /// `<app data>/house`, where team plans are kept (`team plan`, `apply --hash`, `undo`); `None` where there is none.
    pub house: Option<&'a Path>,
}

/// The surface an apply or an undo is recorded as: `gui` when the app's hold ran this command (it says so in
/// `BOOPIS_SURFACE`), the owner's terminal otherwise. Either is the owner's: a bot's process is refused first.
fn surface() -> &'static str {
    if std::env::var("BOOPIS_SURFACE").as_deref() == Ok("gui") {
        "gui"
    } else {
        "cli"
    }
}

/// What a bot reads when it runs an owner-only command (B47, H5).
pub const BOT_REFUSAL: &str = "A bot cannot change the team. The owner applies plans in boopis.";

fn fail(ctx: &mut Ctx<'_>, line: &str) {
    let _ = writeln!(ctx.err, "boopis: {line}");
}

fn load(ctx: &Ctx<'_>, file: &str) -> Result<Team, String> {
    let (text, base) = if file == "-" {
        (
            (ctx.stdin)().map_err(|e| e.to_string())?,
            std::env::current_dir().unwrap_or_default(),
        )
    } else {
        let p = Path::new(file);
        let text = std::fs::read_to_string(p).map_err(|e| format!("{file}: {e}"))?;
        (
            text,
            p.parent()
                .map(Path::to_path_buf)
                .filter(|b| !b.as_os_str().is_empty())
                .unwrap_or_else(|| ".".into()),
        )
    };
    Team::parse(&text, &base).map_err(|e| format!("{file} is not a usable team:\n{e}"))
}

/// `boopis team ...`. Returns the exit code.
pub async fn team(args: &[String], ctx: &mut Ctx<'_>) -> i32 {
    let Some((sub, rest)) = args.split_first() else {
        for l in super::help::page_of("team") {
            let _ = writeln!(ctx.err, "{l}");
        }
        return 2;
    };
    match sub.as_str() {
        "check" => check(rest, ctx),
        "apply" | "undo" | "retry" => {
            // B47, H5: every form of apply, and undo, is the owner's; a process the engine started is refused before
            // anything is read
            if let Some(rule) = ctx.bot_caller {
                tracing::info!(rule, "boopis team {sub} refused a bot's process (B47)");
                fail(ctx, BOT_REFUSAL);
                return 2;
            }
            if sub == "undo" {
                undo_cmd(rest, ctx).await
            } else if sub == "retry" {
                retry_cmd(rest, ctx).await
            } else if rest
                .iter()
                .any(|a| a == "--hash" || a.starts_with("--hash="))
            {
                apply_hash_cmd(rest, ctx).await
            } else {
                apply_cmd(rest, ctx).await
            }
        }
        "plan" => plan_cmd(rest, ctx).await,
        "export" => export_cmd(rest, ctx).await,
        other => {
            fail(
                ctx,
                &format!(
                    "team {other} is not a command. {}",
                    super::help::hint("team")
                ),
            );
            2
        }
    }
}

fn check(rest: &[String], ctx: &mut Ctx<'_>) -> i32 {
    let a = match Args::read(rest, &[("json", Kind::Switch)]) {
        Ok(a) => a,
        Err(u) => {
            fail(ctx, &u.0);
            return 2;
        }
    };
    let [file] = a.plain.as_slice() else {
        fail(ctx, "team check takes one file");
        return 2;
    };
    match load(ctx, file) {
        Ok(t) => {
            let _ = if a.has("json") {
                writeln!(
                    ctx.out,
                    "{}",
                    json!({"ok": true, "bots": t.bots.len(), "rooms": t.rooms.len(), "boards": t.boards.len(), "cron": t.cron.len()})
                )
            } else {
                writeln!(
                    ctx.out,
                    "{file} is a team of {} bots, {} rooms, {} boards and {} jobs",
                    t.bots.len(),
                    t.rooms.len(),
                    t.boards.len(),
                    t.cron.len()
                )
            };
            0
        }
        Err(e) => {
            fail(ctx, &e);
            1
        }
    }
}

fn print_plan(ctx: &mut Ctx<'_>, p: &Plan, json: bool) {
    if json {
        let _ = writeln!(ctx.out, "{}", json!({"type": "plan", "plan": p}));
        return;
    }
    for a in &p.actions {
        let _ = writeln!(ctx.out, "{} {}  {}", a.mark, a.target, a.what);
    }
    for n in &p.notes {
        let _ = writeln!(ctx.out, "note: {n}");
    }
    for n in &p.problems {
        let _ = writeln!(ctx.err, "problem: {n}");
    }
    if p.actions.is_empty() && p.problems.is_empty() {
        let _ = writeln!(ctx.out, "nothing to change: the team is as the file says");
    }
}

async fn apply_cmd(rest: &[String], ctx: &mut Ctx<'_>) -> i32 {
    let a = match Args::read(
        rest,
        &[
            ("dry-run", Kind::Switch),
            ("prune", Kind::Switch),
            ("json", Kind::Switch),
        ],
    ) {
        Ok(a) => a,
        Err(u) => {
            fail(ctx, &u.0);
            return 2;
        }
    };
    let [file] = a.plain.as_slice() else {
        fail(
            ctx,
            &format!("team apply takes one file. {}", super::help::hint("team")),
        );
        return 2;
    };
    let team = match load(ctx, file) {
        Ok(t) => t,
        Err(e) => {
            fail(ctx, &e);
            return 1;
        }
    };
    let now = match ctx.backend.read().await {
        Ok(n) => n,
        Err(e) => {
            fail(
                ctx,
                &format!(
                    "could not read what is there: {}",
                    crate::error::unless_engine("hx.engine.refused", &e.to_string())
                ),
            );
            return 1;
        }
    };
    let p = plan::plan(&team, &now, a.has("prune"));
    let json = a.has("json");
    print_plan(ctx, &p, json);
    if !p.problems.is_empty() {
        fail(
            ctx,
            "nothing was changed: fix the problems above and run it again",
        );
        return 1;
    }
    if a.has("dry-run") {
        if !json {
            let _ = writeln!(
                ctx.out,
                "dry run: nothing was changed ({} to do)",
                p.actions.len()
            );
        }
        return 0;
    }
    let wanted: std::collections::BTreeMap<String, Vec<String>> = team
        .bots
        .iter()
        .filter(|(_, b)| !b.skills.is_empty())
        .map(|(n, b)| (n.clone(), b.skills.clone()))
        .collect();
    let report = match apply::apply(ctx.backend, &p, &wanted).await {
        Ok(r) => r,
        Err(e) => {
            fail(ctx, &e.to_string());
            return 1;
        }
    };
    if json {
        let _ = writeln!(ctx.out, "{}", json!({"type": "applied", "report": report}));
    } else {
        for d in &report.done {
            let tail = d.error.as_ref().map_or(String::new(), |e| format!(": {e}"));
            let _ = writeln!(
                ctx.out,
                "{} {} {}  {}{tail}",
                d.result, d.mark, d.target, d.what
            );
        }
        for w in &report.warnings {
            let _ = writeln!(ctx.out, "note: {w}");
        }
        let ok = report.done.iter().filter(|d| d.result == "ok").count();
        let _ = writeln!(ctx.out, "{ok} of {} done", report.done.len());
    }
    i32::from(!report.all_ok())
}

fn print_held(ctx: &mut Ctx<'_>, v: &serde_json::Value, json: bool) {
    if json {
        let _ = writeln!(ctx.out, "{v}");
        return;
    }
    let actions = v["plan"]["actions"]
        .as_array()
        .or_else(|| v["actions"].as_array())
        .cloned()
        .unwrap_or_default();
    for a in &actions {
        let _ = writeln!(
            ctx.out,
            "{} {}  {}",
            a["mark"].as_str().unwrap_or(" "),
            a["target"].as_str().unwrap_or(""),
            a["what"].as_str().unwrap_or("")
        );
    }
    let _ = writeln!(
        ctx.out,
        "plan {} ({})",
        v["plan_hash"].as_str().unwrap_or(""),
        v["state"].as_str().unwrap_or("")
    );
}

/// A plan's refusal: in words on standard error, and with `--json` as `{ok: false, code, message}` on standard output (what
/// the app reads when its hold runs this command).
fn refused(ctx: &mut Ctx<'_>, r: &boopis_hostops::Refusal, json: bool) -> i32 {
    if json {
        let _ = writeln!(
            ctx.out,
            "{}",
            json!({"ok": false, "code": r.code, "message": r.message})
        );
    }
    fail(ctx, &format!("{} ({})", r.message, r.code));
    1
}

fn house<'a>(ctx: &mut Ctx<'a>) -> Option<&'a Path> {
    let h = ctx.house;
    if h.is_none() {
        fail(ctx, "this machine has no data folder for team plans");
    }
    h
}

/// `boopis team plan <file|-> [--reason TEXT] [--job ID] [--json]`: plan a fragment over the team and keep the proposal.
async fn plan_cmd(rest: &[String], ctx: &mut Ctx<'_>) -> i32 {
    let a = match Args::read(
        rest,
        &[
            ("json", Kind::Switch),
            ("reason", Kind::Value),
            ("job", Kind::Value),
        ],
    ) {
        Ok(a) => a,
        Err(u) => {
            fail(ctx, &u.0);
            return 2;
        }
    };
    let [file] = a.plain.as_slice() else {
        fail(
            ctx,
            &format!("team plan takes one file. {}", super::help::hint("team")),
        );
        return 2;
    };
    let text = if file == "-" {
        (ctx.stdin)().map_err(|e| e.to_string())
    } else {
        std::fs::read_to_string(file).map_err(|e| format!("{file}: {e}"))
    };
    let text = match text {
        Ok(t) => t,
        Err(e) => {
            fail(ctx, &e);
            return 1;
        }
    };
    let Some(house) = house(ctx) else { return 1 };
    let reason = a
        .value("reason")
        .unwrap_or("Planned with boopis team plan")
        .to_owned();
    let job = a.value("job").map(str::to_owned);
    match held::propose(
        ctx.backend,
        house,
        &text,
        &reason,
        job.as_deref(),
        boopis_hostops::now_ms(),
    )
    .await
    {
        Ok(v) => {
            print_held(ctx, &v, a.has("json"));
            0
        }
        Err(r) => refused(ctx, &r, a.has("json")),
    }
}

/// What an apply says as it goes with `--progress`: one JSON line on standard output for each step, which the app that ran
/// the command turns into its events. The report is the last line, as ever.
struct Lines;

impl Lines {
    fn say(line: &serde_json::Value) {
        use std::io::Write as _;
        let mut out = std::io::stdout().lock();
        let _ = writeln!(out, "{line}");
        let _ = out.flush();
    }
}

impl Progress for Lines {
    fn successor(&self, hash: &str, retry_of: &str) {
        Self::say(&json!({"type": "successor", "plan_hash": hash, "retry_of": retry_of}));
    }

    fn step(
        &self,
        hash: &str,
        index: usize,
        action: &Action,
        state: &'static str,
        reason: Option<&str>,
    ) {
        Self::say(&json!({
            "type": "progress", "plan_hash": hash, "action": index, "id": format!("a{index}"),
            "target": action.target, "name": action.target.strip_prefix("bot "),
            "state": state, "reason": reason,
        }));
    }
}

/// `boopis team apply --hash <plan_hash> [--json] [--progress]`: apply a stored plan after the hold's checks.
async fn apply_hash_cmd(rest: &[String], ctx: &mut Ctx<'_>) -> i32 {
    let a = match Args::read(
        rest,
        &[
            ("json", Kind::Switch),
            ("hash", Kind::Value),
            ("progress", Kind::Switch),
        ],
    ) {
        Ok(a) => a,
        Err(u) => {
            fail(ctx, &u.0);
            return 2;
        }
    };
    let Some(hash) = a.value("hash").map(str::to_owned) else {
        fail(ctx, "team apply --hash needs a plan's hash");
        return 2;
    };
    let Some(house) = house(ctx) else { return 1 };
    let told: &dyn Progress = if a.has("progress") {
        &Lines
    } else {
        &held::Silent
    };
    match held::apply_held_with(
        ctx.backend,
        house,
        &hash,
        surface(),
        boopis_hostops::now_ms(),
        told,
    )
    .await
    {
        Ok(v) => {
            print_held(ctx, &v, a.has("json"));
            i32::from(v["state"] != "applied")
        }
        Err(r) => refused(ctx, &r, a.has("json")),
    }
}

/// `boopis team retry <plan_hash> [--json] [--progress]`: try a failed plan again. What is still to do is planned as a new
/// plan that names the failed one, and applied at once.
async fn retry_cmd(rest: &[String], ctx: &mut Ctx<'_>) -> i32 {
    let a = match Args::read(rest, &[("json", Kind::Switch), ("progress", Kind::Switch)]) {
        Ok(a) => a,
        Err(u) => {
            fail(ctx, &u.0);
            return 2;
        }
    };
    let [hash] = a.plain.as_slice() else {
        fail(
            ctx,
            &format!(
                "team retry takes one plan's hash. {}",
                super::help::hint("team")
            ),
        );
        return 2;
    };
    let Some(house) = house(ctx) else { return 1 };
    let told: &dyn Progress = if a.has("progress") {
        &Lines
    } else {
        &held::Silent
    };
    match held::retry(
        ctx.backend,
        house,
        hash,
        surface(),
        boopis_hostops::now_ms(),
        told,
    )
    .await
    {
        Ok(v) => {
            print_held(ctx, &v, a.has("json"));
            i32::from(v["state"] != "applied" && v["nothing_left"] != true)
        }
        Err(r) => refused(ctx, &r, a.has("json")),
    }
}

/// `boopis team undo <plan_hash> [--json]`: plan the way back from an applied plan; it is applied by its own hash.
async fn undo_cmd(rest: &[String], ctx: &mut Ctx<'_>) -> i32 {
    let a = match Args::read(rest, &[("json", Kind::Switch)]) {
        Ok(a) => a,
        Err(u) => {
            fail(ctx, &u.0);
            return 2;
        }
    };
    let [hash] = a.plain.as_slice() else {
        fail(
            ctx,
            &format!(
                "team undo takes one plan's hash. {}",
                super::help::hint("team")
            ),
        );
        return 2;
    };
    let Some(house) = house(ctx) else { return 1 };
    match held::undo(
        ctx.backend,
        house,
        hash,
        surface(),
        boopis_hostops::now_ms(),
    )
    .await
    {
        Ok(v) => {
            print_held(ctx, &v, a.has("json"));
            0
        }
        Err(r) => refused(ctx, &r, a.has("json")),
    }
}

async fn export_cmd(rest: &[String], ctx: &mut Ctx<'_>) -> i32 {
    let a = match Args::read(
        rest,
        &[
            ("output", Kind::Value),
            ("force", Kind::Switch),
            ("json", Kind::Switch),
        ],
    ) {
        Ok(a) => a,
        Err(u) => {
            fail(ctx, &u.0);
            return 2;
        }
    };
    if !a.plain.is_empty() {
        fail(ctx, "team export takes no arguments");
        return 2;
    }
    let now = match ctx.backend.read().await {
        Ok(n) => n,
        Err(e) => {
            fail(
                ctx,
                &format!(
                    "could not read what is there: {}",
                    crate::error::unless_engine("hx.engine.refused", &e.to_string())
                ),
            );
            return 1;
        }
    };
    let done = export::export(&now);
    for w in &done.warnings {
        fail(ctx, &format!("note: {w}"));
    }
    let text = if a.has("json") {
        serde_json::to_string_pretty(&done.team).unwrap_or_default() + "\n"
    } else {
        match done.team.to_yaml() {
            Ok(t) => t,
            Err(e) => {
                fail(ctx, &e.to_string());
                return 1;
            }
        }
    };
    match a.value("output") {
        Some(path) => {
            if Path::new(path).exists() && !a.has("force") {
                fail(ctx, &format!("{path} exists; add --force to replace it"));
                return 1;
            }
            if let Err(e) = std::fs::write(path, text) {
                fail(ctx, &format!("{path}: {e}"));
                return 1;
            }
            let _ = writeln!(ctx.out, "wrote {path}");
        }
        None => {
            let _ = write!(ctx.out, "{text}");
        }
    }
    0
}

#[cfg(test)]
mod tests;
