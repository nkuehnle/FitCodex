//! What your good training days have in common, and your bad ones.
//!
//! Each day is scored by how its lifts did against their own last few sessions in the same rep
//! range (the middle lift counts), then against the days around it, so a cut or a gain doesn't
//! make a whole month good or bad. The best third are good days, the worst third bad ones (days
//! that matched the ones around them are neither). For
//! each circumstance (sleep, time of day, rest, food, ...) the two groups are compared with a
//! rank test. Several circumstances are tested at once, so "clear" asks for more than the usual
//! 1-in-20 (divided by how many there are) and "maybe" is just the usual one. It describes what
//! went together, not what caused what.

use std::collections::{BTreeMap, HashMap, HashSet};

use chrono::{Duration, NaiveDate};
use serde::Serialize;

use crate::Result;
use crate::db::Db;
use crate::fatigue::typical_change;
use crate::stats::Role;
use crate::trend::{MAX_PLAUSIBLE_CHANGE, SessionBest, median};

/// How far back the days go.
const WINDOW_DAYS: i64 = 365;
/// A lift is compared with up to this many of its sessions...
const PRIOR_SESSIONS: usize = 5;
/// ...at least this many...
const MIN_PRIOR: usize = 3;
/// ...from the days before it.
const PRIOR_DAYS: i64 = 60;
/// Lifts a day needs to be scored.
const MIN_LIFTS: usize = 2;
/// The days around a day it's judged against, either side, and how many there must be.
const AROUND_DAYS: i64 = 28;
const MIN_AROUND: usize = 4;
/// Scored days needed before there's anything to say.
pub const MIN_DAYS: usize = 24;
/// A day this close to the ones around it is an ordinary one.
const ORDINARY: f64 = 0.0025;
/// Good and bad days that must have a circumstance recorded, each, to compare it.
const MIN_GROUP: usize = 8;

/// What's compared, in the order shown.
const KINDS: [&str; 7] = ["sleep_s", "hrv_ms", "resting_hr", "kcal_before", "start_min", "rest_days", "week_sets"];

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Verdict {
    Clear,
    Maybe,
    None,
}

#[derive(Debug, Clone, Serialize)]
pub struct Factor {
    /// "sleep_s" (the night before), "hrv_ms", "resting_hr" (that morning), "kcal_before" (the day
    /// before), "start_min" (minutes after midnight), "rest_days" (since the day's muscles were
    /// last trained), "week_sets" (in the 7 days before).
    pub kind: &'static str,
    /// The middle good day and the middle bad day.
    pub good: f64,
    pub bad: f64,
    pub verdict: Verdict,
}

/// How a lift does when it comes earlier or later in the workout than usual, against the day's
/// other lifts (0.01 = 1 % better).
#[derive(Debug, Clone, Serialize)]
pub struct OrderEffect {
    pub earlier: f64,
    pub later: f64,
    pub verdict: Verdict,
}

#[derive(Debug, Clone, Serialize)]
pub struct ScoredDay {
    pub workout_id: i64,
    pub name: String,
    pub date: String,
    /// Against the days around it: 0.02 = lifts 2 % better.
    pub score: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct GoodDays {
    /// Days scored; under `needed` nothing else is filled in.
    pub days: usize,
    pub needed: usize,
    pub good: usize,
    pub bad: usize,
    pub factors: Vec<Factor>,
    pub order: Option<OrderEffect>,
    /// Kinds without enough recorded days to compare.
    pub missing: Vec<&'static str>,
    pub best: Vec<ScoredDay>,
    pub worst: Vec<ScoredDay>,
}

/// Two-sided p-value of the Mann-Whitney rank test (normal approximation, corrected for ties).
fn rank_test(a: &[f64], b: &[f64]) -> f64 {
    let mut all: Vec<(f64, bool)> = a.iter().map(|&v| (v, true)).chain(b.iter().map(|&v| (v, false))).collect();
    all.sort_by(|x, y| x.0.total_cmp(&y.0));
    let (n1, n2, n) = (a.len() as f64, b.len() as f64, all.len() as f64);
    let (mut rank_sum, mut ties, mut i) = (0.0, 0.0, 0);
    while i < all.len() {
        let j = all[i..].iter().take_while(|x| x.0 == all[i].0).count();
        let rank = i as f64 + (j as f64 + 1.0) / 2.0;
        rank_sum += rank * all[i..i + j].iter().filter(|x| x.1).count() as f64;
        ties += (j as f64).powi(3) - j as f64;
        i += j;
    }
    let u = rank_sum - n1 * (n1 + 1.0) / 2.0;
    let var = n1 * n2 / 12.0 * (n + 1.0 - ties / (n * (n - 1.0)));
    if var <= 0.0 {
        return 1.0;
    }
    let z = ((u - n1 * n2 / 2.0).abs() - 0.5).max(0.0) / var.sqrt();
    // Normal tail (Abramowitz & Stegun 26.2.17).
    let t = 1.0 / (1.0 + 0.231_641_9 * z);
    let poly = t * (0.319_381_530 + t * (-0.356_563_782 + t * (1.781_477_937 + t * (-1.821_255_978 + t * 1.330_274_429))));
    (2.0 * (-z * z / 2.0).exp() / (2.0 * std::f64::consts::PI).sqrt() * poly).min(1.0)
}

fn verdict(a: &[f64], b: &[f64], tests: usize) -> Verdict {
    match rank_test(a, b) {
        p if p < 0.05 / tests as f64 => Verdict::Clear,
        p if p < 0.05 => Verdict::Maybe,
        _ => Verdict::None,
    }
}

struct Day {
    date: NaiveDate,
    /// Each lift's change and how much earlier (−) or later (+) than usual it came.
    lifts: Vec<(f64, f64)>,
    raw: f64,
    score: f64,
}

impl Db {
    pub fn good_days(&self, today: NaiveDate) -> Result<GoodDays> {
        let from = today - Duration::days(WINDOW_DAYS);
        let (load_from, to) = ((from - Duration::days(PRIOR_DAYS)).to_string(), today.to_string());
        let off = self.off()?;

        // The day's workout, the order of its exercises, and every day's sets.
        let mut workout: BTreeMap<NaiveDate, (i64, String, String)> = BTreeMap::new();
        let mut order: HashMap<NaiveDate, Vec<i64>> = HashMap::new();
        let mut sets: BTreeMap<NaiveDate, f64> = BTreeMap::new();
        for s in self.work_sets(None, Some(&load_from), Some(&to))? {
            let Some(ex) = s.exercise_id else { continue };
            let d = s.date();
            workout.entry(d).or_insert_with(|| (s.workout_id, s.workout_name.clone(), s.at.clone()));
            let o = order.entry(d).or_default();
            if !o.contains(&ex) {
                o.push(ex);
            }
            *sets.entry(d).or_default() += 1.0;
        }
        let mut usual_place: HashMap<i64, Vec<f64>> = HashMap::new();
        for exs in order.values() {
            for (i, ex) in exs.iter().enumerate() {
                usual_place.entry(*ex).or_default().push(i as f64);
            }
        }
        let usual_place: HashMap<i64, f64> = usual_place.into_iter().filter_map(|(ex, mut v)| median(&mut v).map(|m| (ex, m))).collect();

        // ---- Score every day ----
        let mut lifts: BTreeMap<NaiveDate, Vec<(f64, f64)>> = BTreeMap::new();
        for (ex, sessions) in self.session_bests(Some(&load_from), Some(&to))? {
            for (i, s) in sessions.iter().enumerate() {
                if s.date < from || off.rebuilding(s.date) {
                    continue;
                }
                let prior: Vec<SessionBest> =
                    sessions[..i].iter().rev().filter(|p| p.date < s.date && (s.date - p.date).num_days() <= PRIOR_DAYS).take(PRIOR_SESSIONS).cloned().collect();
                if prior.len() < MIN_PRIOR {
                    continue;
                }
                let Some(change) = typical_change(&prior, std::slice::from_ref(s)).filter(|c| c.abs() <= MAX_PLAUSIBLE_CHANGE) else { continue };
                let place = order.get(&s.date).and_then(|o| o.iter().position(|x| *x == ex)).unwrap_or(0) as f64;
                lifts.entry(s.date).or_default().push((change, place - usual_place.get(&ex).copied().unwrap_or(place)));
            }
        }
        let mut days: Vec<Day> = lifts
            .into_iter()
            .filter(|(_, l)| l.len() >= MIN_LIFTS)
            .filter_map(|(date, lifts)| {
                let raw = median(&mut lifts.iter().map(|l| l.0).collect::<Vec<_>>())?;
                Some(Day { date, lifts, raw, score: 0.0 })
            })
            .collect();
        let raws: Vec<(NaiveDate, f64)> = days.iter().map(|d| (d.date, d.raw)).collect();
        days.retain_mut(|d| {
            let mut around: Vec<f64> =
                raws.iter().filter(|(x, _)| *x != d.date && (*x - d.date).num_days().abs() <= AROUND_DAYS).map(|x| x.1).collect();
            let enough = around.len() >= MIN_AROUND;
            d.score = d.raw - median(&mut around).unwrap_or(0.0);
            enough
        });
        let mut out = GoodDays {
            days: days.len(),
            needed: MIN_DAYS,
            good: 0,
            bad: 0,
            factors: vec![],
            order: None,
            missing: vec![],
            best: vec![],
            worst: vec![],
        };
        if days.len() < MIN_DAYS {
            return Ok(out);
        }

        // ---- What was going on that day ----
        let muscles = self.muscle_map()?;
        let primary = |ex: &i64| muscles.get(ex).into_iter().flatten().filter(|(_, r)| *r == Role::Primary).map(|(m, _)| m.clone());
        let mut rest: HashMap<NaiveDate, f64> = HashMap::new();
        let mut last: HashMap<String, NaiveDate> = HashMap::new();
        for d in workout.keys() {
            let today: HashSet<String> = order[d].iter().flat_map(primary).collect();
            let gaps: Vec<f64> = today.iter().filter_map(|m| last.get(m)).map(|l| (*d - *l).num_days() as f64).collect();
            if !gaps.is_empty() {
                rest.insert(*d, gaps.iter().sum::<f64>() / gaps.len() as f64);
            }
            last.extend(today.into_iter().map(|m| (m, *d)));
        }
        let mut watch: HashMap<String, [Option<f64>; 3]> = HashMap::new();
        for h in self.day_health()? {
            let e = watch.entry(h.date).or_default();
            for (slot, v) in e.iter_mut().zip([h.sleep_s.map(|x| x as f64), h.hrv_ms, h.resting_hr.map(|x| x as f64)]) {
                *slot = slot.or(v);
            }
        }
        let mut stmt = self.conn().prepare("SELECT date, calories FROM diet_day WHERE calories > 0")?;
        let kcal: HashMap<String, f64> = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<rusqlite::Result<_>>()?;
        let value = |d: NaiveDate, kind: &str| -> Option<f64> {
            let health = |i: usize| watch.get(&d.to_string()).and_then(|w| w[i]);
            match kind {
                "sleep_s" => health(0),
                "hrv_ms" => health(1),
                "resting_hr" => health(2),
                "kcal_before" => kcal.get(&(d - Duration::days(1)).to_string()).copied(),
                "start_min" => {
                    let at = &workout.get(&d)?.2;
                    let part = |r: std::ops::Range<usize>| at.get(r)?.parse::<f64>().ok();
                    Some(part(11..13)? * 60.0 + part(14..16)?)
                }
                "rest_days" => rest.get(&d).copied(),
                _ => Some(sets.range(d - Duration::days(7)..d).map(|x| x.1).sum()),
            }
        };

        // ---- Good against bad ----
        days.sort_by(|a, b| b.score.total_cmp(&a.score));
        let third = days.len() / 3;
        out.good = days[..third].iter().filter(|d| d.score > ORDINARY).count();
        out.bad = days[days.len() - third..].iter().filter(|d| d.score < -ORDINARY).count();
        let (good, bad) = (&days[..out.good], &days[days.len() - out.bad..]);
        let tests = KINDS.len() + 1;
        for kind in KINDS {
            let of = |g: &[Day]| -> Vec<f64> { g.iter().filter_map(|d| value(d.date, kind)).collect() };
            let (mut g, mut b) = (of(good), of(bad));
            if g.len() < MIN_GROUP || b.len() < MIN_GROUP {
                out.missing.push(kind);
                continue;
            }
            let verdict = verdict(&g, &b, tests);
            out.factors.push(Factor { kind, good: median(&mut g).unwrap_or(0.0), bad: median(&mut b).unwrap_or(0.0), verdict });
        }
        // A lift against the day's other lifts, so a good day doesn't count as a good place.
        let of = |f: fn(f64) -> bool| -> Vec<f64> { days.iter().flat_map(|d| d.lifts.iter().filter(move |l| f(l.1)).map(move |l| l.0 - d.raw)).collect() };
        let (mut earlier, mut later) = (of(|p| p <= -1.0), of(|p| p >= 1.0));
        if earlier.len() >= MIN_GROUP && later.len() >= MIN_GROUP {
            let verdict = verdict(&earlier, &later, tests);
            out.order = Some(OrderEffect { earlier: median(&mut earlier).unwrap_or(0.0), later: median(&mut later).unwrap_or(0.0), verdict });
        }
        let named = |d: &Day| {
            let (id, name, _) = &workout[&d.date];
            ScoredDay { workout_id: *id, name: name.clone(), date: d.date.to_string(), score: d.score }
        };
        out.best = good.iter().take(3).map(named).collect();
        out.worst = bad.iter().rev().take(3).map(named).collect();
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::params;

    const LIFTS: [&str; 4] = ["bench-press-barbell", "squat-barbell", "deadlift-barbell", "bicep-curl-dumbbell"];

    /// Three workouts a week for `n` workouts; `noise` jitters each one, `sleep_pays` ties it to sleep.
    fn db(n: i64, sleep_pays: bool) -> (Db, NaiveDate) {
        let db = Db::open_in_memory().unwrap();
        let ids: Vec<i64> = LIFTS.iter().map(|s| db.exercise_id(s).unwrap().unwrap()).collect();
        let start = NaiveDate::from_ymd_opt(2026, 3, 2).unwrap();
        let (c, mut seed) = (db.conn(), 7_i64);
        let mut roll = || {
            seed = (seed * 1103 + 12345) % 65536;
            seed as f64 / 65536.0 - 0.5
        };
        for i in 0..n {
            let d = start + Duration::days(i / 3 * 7 + i % 3 * 2);
            let (sleep, luck) = (roll(), roll());
            let form = 1.0 + 0.06 * if sleep_pays { sleep + 0.2 * luck } else { luck };
            c.execute("INSERT INTO workout (id, name, started_at_local, finished) VALUES (?1, 'Full', ?2, 1)", params![i + 1, format!("{d} 18:{:02}:00", i % 60)]).unwrap();
            c.execute("INSERT INTO day_health (date, source, sleep_s) VALUES (?1, 'watch', ?2)", params![d.to_string(), (25200.0 + 7200.0 * sleep) as i64]).unwrap();
            for (k, ex) in ids.iter().enumerate() {
                c.execute("INSERT INTO workout_exercise (workout_id, position, source_name, exercise_id) VALUES (?1, ?2, 'x', ?3)", params![i + 1, k as i64, ex]).unwrap();
                // Slow progress on top, which mustn't matter.
                let kg = 60.0 * (1.0 + 0.003 * i as f64) * form;
                c.execute("INSERT INTO workout_set (workout_exercise_id, position, set_type, weight_kg, reps, completed) VALUES (?1, 0, 'normal', ?2, 8, 1)", params![c.last_insert_rowid(), kg]).unwrap();
            }
        }
        (db, start + Duration::days(n / 3 * 7))
    }

    #[test]
    fn rank_test_matches_known_values() {
        let (a, b): (Vec<f64>, Vec<f64>) = ((1..=10).map(f64::from).collect(), (11..=20).map(f64::from).collect());
        // Fully separated 10 vs 10: z = 3.742, p = 0.00018.
        assert!((rank_test(&a, &b) - 0.000183).abs() < 1e-5, "{}", rank_test(&a, &b));
        assert!(rank_test(&a, &a) > 0.99);
        assert_eq!(rank_test(&[5.0; 9], &[5.0; 9]), 1.0);
    }

    #[test]
    fn finds_the_sleep_behind_good_days() {
        let (db, today) = db(90, true);
        let g = db.good_days(today).unwrap();
        assert!(g.days > 70 && g.good > 20 && g.bad > 20, "{} {} {}", g.days, g.good, g.bad);
        let sleep = g.factors.iter().find(|f| f.kind == "sleep_s").unwrap();
        assert_eq!(sleep.verdict, Verdict::Clear);
        assert!(sleep.good > sleep.bad + 1800.0, "{sleep:?}");
        assert_eq!(g.missing, ["hrv_ms", "resting_hr", "kcal_before"]);
        assert!(g.best[0].score > 0.01 && g.worst[0].score < -0.01);
        assert!(g.order.is_none(), "always the same order");
    }

    #[test]
    fn says_nothing_when_there_is_nothing() {
        let (db, today) = db(90, false);
        let g = db.good_days(today).unwrap();
        assert!(g.factors.iter().all(|f| f.verdict != Verdict::Clear), "{:?}", g.factors);
        // Too few days to say.
        let (db, today) = self::db(15, true);
        let g = db.good_days(today).unwrap();
        assert!(g.days < MIN_DAYS && g.factors.is_empty() && g.best.is_empty());
    }
}
