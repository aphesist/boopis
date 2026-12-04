//! The look a planned bot is given when its plan gives none, so the plan's card and the bot that is made wear one orb.
//!
//! A look is a shape and a colour, and the app draws a bot that has none with the look its name gives (`lookFor`,
//! `ui/src/components/look.ts`): the same name, the same look, on every machine. A planned bot with no `look:` gets that
//! one, unless another bot (one that is there, or another in the same plan) wears it already; then the name is tried again with
//! a count after it until a look is free. The result is written into the plan's team file, so it is part of the plan (and its
//! hash) and the bot is made with it: nothing is drawn on the card that the bot does not have.

use std::collections::BTreeSet;

use super::plan::Current;
use super::spec::{Look, SHAPES, Team};

/// The colours of the app's picker (`SWATCHES`, `ui/src/components/look.ts`; a test keeps the two lists one).
pub const COLORS: &[&str] = &[
    "#efece6", "#a6a6ab", "#1c1c24", "#c4834a", "#f23b5a", "#f5a337", "#2fd26a", "#4fc9a8",
    "#3b82f6", "#6d5cf0", "#9b5cf6", "#f472b6",
];

/// FNV-1a over the UTF-16 units of a name, as the app's `hash` does.
fn hash(text: &str) -> u32 {
    let mut h: u32 = 0x811c_9dc5;
    for unit in text.encode_utf16() {
        h ^= u32::from(unit);
        h = h.wrapping_mul(0x0100_0193);
    }
    h
}

/// The look a name has until it is given one: the app's `lookFor`.
#[must_use]
pub fn look_for(name: &str) -> Look {
    let h = hash(name);
    // both lists are a few entries long, so the index always fits
    let color = COLORS[h as usize % COLORS.len()];
    let shape = SHAPES[(h >> 8) as usize % SHAPES.len()];
    Look {
        shape: shape.to_owned(),
        color: color.to_owned(),
    }
}

fn key(look: &Look) -> (String, String) {
    (look.shape.to_lowercase(), look.color.to_lowercase())
}

/// The first look for `name` that is not in `taken`: its own, then the name with a count after it.
#[must_use]
pub fn free_look(name: &str, taken: &BTreeSet<(String, String)>) -> Look {
    let mut candidate = look_for(name);
    for n in 1..=(COLORS.len() * SHAPES.len() * 2) {
        if !taken.contains(&key(&candidate)) {
            return candidate;
        }
        candidate = look_for(&format!("{name}#{n}"));
    }
    candidate
}

/// Give each bot of `team` that is not there yet (`now`) and has no look a look no other bot wears: the bots that are there
/// are counted with the look they have, or the look their name gives. In the team's order, so the same plan gets the same looks.
/// The names of the bots that were given one.
pub fn assign(team: &mut Team, now: &Current) -> Vec<String> {
    let mut taken: BTreeSet<(String, String)> = now
        .bots
        .iter()
        .map(|(name, b)| key(&b.look.clone().unwrap_or_else(|| look_for(name))))
        .collect();
    // a look the plan gives itself is taken too, wherever it comes in the list
    for (name, bot) in &team.bots {
        if !now.bots.contains_key(name)
            && let Some(l) = &bot.look
        {
            taken.insert(key(l));
        }
    }
    let mut given = Vec::new();
    for (name, bot) in &mut team.bots {
        if now.bots.contains_key(name) || bot.look.is_some() {
            continue;
        }
        let look = free_look(name, &taken);
        taken.insert(key(&look));
        bot.look = Some(look);
        given.push(name.clone());
    }
    given
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::team::plan::BotNow;
    use crate::team::spec::Bot;

    fn team(names: &[&str]) -> Team {
        Team {
            version: 1,
            bots: names
                .iter()
                .map(|n| ((*n).to_owned(), Bot::default()))
                .collect(),
            ..Team::default()
        }
    }

    #[test]
    fn the_colours_are_the_apps() {
        let ts = std::fs::read_to_string(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../ui/src/components/look.ts"
        ))
        .unwrap();
        let start = ts.find("export const SWATCHES").unwrap();
        let end = ts[start..].find("];").unwrap();
        let listed: Vec<&str> = ts[start..start + end]
            .split('\'')
            .skip(1)
            .step_by(2)
            .filter(|s| s.starts_with('#'))
            .collect();
        assert_eq!(listed, COLORS);
    }

    #[test]
    fn a_name_has_the_look_the_app_draws_it_with() {
        // `lookFor('kai')` in the app: FNV-1a over the name's UTF-16 units
        assert_eq!(look_for("kai"), look_for("kai"));
        assert_ne!(look_for("kai"), look_for("pixel"));
        let l = look_for("kai");
        assert!(SHAPES.contains(&l.shape.as_str()) && COLORS.contains(&l.color.as_str()));
        // the app's FNV-1a of "" is its offset basis, 0x811c9dc5: its look is colour 0x811c9dc5 % 12, shape (that >> 8) % 15
        let basis = 0x811c_9dc5_u32;
        assert_eq!(look_for("").color, COLORS[basis as usize % 12]);
        assert_eq!(look_for("").shape, SHAPES[(basis >> 8) as usize % 15]);
    }

    #[test]
    fn a_bot_with_no_look_gets_one_that_no_other_bot_wears() {
        let mut t = team(&["kai", "pixel", "sage"]);
        let mut now = Current::default();
        // kai is there already, wearing the look sage's name would give
        now.bots.insert(
            "kai".into(),
            BotNow {
                look: Some(look_for("sage")),
                ..BotNow::default()
            },
        );
        let given = assign(&mut t, &now);
        assert_eq!(given, ["pixel", "sage"]);
        assert!(
            t.bots["kai"].look.is_none(),
            "a bot that is there is left alone"
        );
        let (p, s) = (
            t.bots["pixel"].look.clone().unwrap(),
            t.bots["sage"].look.clone().unwrap(),
        );
        assert_ne!(key(&p), key(&s));
        assert_ne!(key(&s), key(&look_for("sage")), "sage's own look was taken");
        assert!(![&p, &s].iter().any(|l| key(l) == key(&look_for("sage"))));
    }

    #[test]
    fn a_look_the_plan_gives_is_kept_and_counted() {
        let mut t = team(&["kai", "pixel"]);
        t.bots.get_mut("kai").unwrap().look = Some(look_for("pixel"));
        let given = assign(&mut t, &Current::default());
        assert_eq!(given, ["pixel"]);
        assert_eq!(t.bots["kai"].look, Some(look_for("pixel")));
        assert_ne!(
            key(t.bots["pixel"].look.as_ref().unwrap()),
            key(&look_for("pixel"))
        );
    }

    #[test]
    fn a_bot_that_is_there_with_no_look_holds_the_look_its_name_gives() {
        let mut now = Current::default();
        now.bots.insert("moss".into(), BotNow::default());
        let mut t = team(&["moss", "fern"]);
        // moss is there with no look, so it wears the look its name gives; the same look is not free for another bot
        let mut taken = BTreeSet::new();
        taken.insert(key(&look_for("moss")));
        assert_ne!(key(&free_look("moss", &taken)), key(&look_for("moss")));
        assert_eq!(assign(&mut t, &now), ["fern"]);
        assert_ne!(
            key(t.bots["fern"].look.as_ref().unwrap()),
            key(&look_for("moss"))
        );
    }

    #[test]
    fn the_same_plan_gets_the_same_looks() {
        let one = {
            let mut t = team(&["kai", "pixel", "sage"]);
            let _ = assign(&mut t, &Current::default());
            t
        };
        let two = {
            let mut t = team(&["kai", "pixel", "sage"]);
            let _ = assign(&mut t, &Current::default());
            t
        };
        assert_eq!(one, two);
        let looks: BTreeSet<_> = one
            .bots
            .values()
            .map(|b| key(b.look.as_ref().unwrap()))
            .collect();
        assert_eq!(looks.len(), 3);
    }
}
