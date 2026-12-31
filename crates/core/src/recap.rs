//! A year of training in numbers, for the swipeable recap.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use chrono::{Datelike, Duration, NaiveDate};
use rusqlite::params;
use serde::Serialize;

use crate::Result;
use crate::balance::{MAX_REPS, against_competitors};
use crate::db::Db;
use crate::stats::{e1rm, week_start};
use crate::trend::matched_change;

/// Sessions of a lift compared at each end of the year, and how far apart they must be.
const END_SESSIONS: usize = 4;
const MIN_SPREAD_DAYS: i64 = 56;

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
pub struct YearTotals {
    pub workouts: usize,
    pub days: usize,
    pub duration_s: i64,
    pub volume_kg: f64,
    pub sets: usize,
    pub reps: i64,
}

/// A lift's best set of the year (by estimated 1RM; it needn't be a record), against competitive
/// lifters of your sex, age and bodyweight that day.
#[derive(Debug, Clone, Serialize)]
pub struct Strongest {
    pub exercise_id: i64,
    pub name: String,
    pub weight_kg: f64,
    pub reps: i64,
    pub date: String,
    pub percentile: f64,
    /// The lowest and highest percentile the reference data can tell apart.
    pub limits: (f64, f64),
    pub tier: String,
    /// The comparison rests on a rough conversion.
    pub rough: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct Improved {
    pub exercise_id: i64,
    pub name: String,
    /// Strength from the year's first sessions to its last: 0.12 = 12 % stronger.
    pub change: f64,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct CardioTotals {
    pub sessions: usize,
    pub duration_s: f64,
    pub distance_m: f64,
    /// Most sessions first (up to 5): (name, sessions).
    pub kinds: Vec<(String, usize)>,
    /// Sessions in each month.
    pub months: [usize; 12],
}

#[derive(Debug, Clone, Serialize)]
pub struct YearRecap {
    pub year: i32,
    /// Years with a workout, newest first.
    pub years: Vec<i32>,
    pub totals: YearTotals,
    /// The year before, up to the same day if this year isn't over. `None` without workouts then.
    pub before: Option<YearTotals>,
    /// Workouts in each month, and in each month of the whole year before.
    pub months: [usize; 12],
    pub before_months: [usize; 12],
    /// Every day trained, with the weight moved, in order.
    pub trained: Vec<(String, f64)>,
    pub off: Vec<String>,
    /// Workouts on each weekday, Monday first.
    pub weekdays: [usize; 7],
    pub longest_streak: usize,
    pub days_off: i64,
    pub prs: usize,
    /// Highest percentile first (up to 5). Machines and cables are left out: the same number on
    /// the stack means something else in every gym.
    pub strongest: Vec<Strongest>,
    /// What the comparison needs: "profile" (sex or birth year) or "bodyweight".
    pub strongest_missing: Option<&'static str>,
    /// Most improved first (up to 5).
    pub improved: Vec<Improved>,
    /// Most sets first (up to 3): (name, sets).
    pub favorites: Vec<(String, usize)>,
    /// Sets per muscle, for the body map.
    pub muscles: Vec<(String, f64)>,
    pub cardio: CardioTotals,
}

impl Db {
    pub fn year_recap(&self, year: i32, today: NaiveDate) -> Result<YearRecap> {
        let day = |y: i32, m: u32, d: u32| NaiveDate::from_ymd_opt(y, m, d).unwrap_or_else(|| NaiveDate::from_ymd_opt(y, m, 28).expect("every month has a 28th"));
        let (from, to) = (day(year, 1, 1), day(year, 12, 31).min(today));
        let (f, t) = (from.to_string(), to.to_string());
        let (totals, dates) = self.year_totals(from, to)?;
        let (_, before_dates) = self.year_totals(day(year - 1, 1, 1), day(year - 1, 12, 31))?;
        let (before, _) = self.year_totals(day(year - 1, 1, 1), day(year - 1, to.month(), to.day()))?;

        let (mut months, mut before_months, mut weekdays) = ([0; 12], [0; 12], [0; 7]);
        for (d, _) in &before_dates {
            before_months[d.month0() as usize] += 1;
        }
        let mut trained: BTreeMap<NaiveDate, f64> = BTreeMap::new();
        for (d, kg) in &dates {
            *trained.entry(*d).or_default() += kg;
            months[d.month0() as usize] += 1;
            weekdays[d.weekday().num_days_from_monday() as usize] += 1;
        }
        let mut stmt = self.conn().prepare("SELECT DISTINCT CAST(substr(started_at_local, 1, 4) AS INTEGER) FROM workout WHERE finished = 1 ORDER BY 1 DESC")?;
        let years: Vec<i32> = stmt.query_map([], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?;

        let off = self.off()?;
        let weeks: BTreeSet<NaiveDate> = trained.keys().map(|d| week_start(*d)).collect();
        let (mut longest, mut run) = (0, 0);
        let mut w = week_start(from);
        while w <= to {
            if weeks.contains(&w) {
                run += 1;
                longest = longest.max(run);
            } else if off.days_in(w, w + Duration::days(6)) == 0 {
                run = 0;
            }
            w += Duration::days(7);
        }

        let mut names: HashMap<i64, String> = HashMap::new();
        let mut set_counts: BTreeMap<i64, usize> = BTreeMap::new();
        let mut stmt = self.conn().prepare("SELECT id, name FROM exercise")?;
        for row in stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))? {
            let (id, name) = row?;
            names.insert(id, name);
        }
        let name = |id: i64| names.get(&id).cloned().unwrap_or_default();
        for s in self.work_sets(None, Some(&f), Some(&t))? {
            if let (Some(ex), Some(_)) = (s.exercise_id, s.reps) {
                *set_counts.entry(ex).or_default() += 1;
            }
        }
        let mut favorites: Vec<(String, usize)> = set_counts.iter().map(|(ex, n)| (name(*ex), *n)).collect();
        favorites.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
        favorites.truncate(3);

        let mut improved: Vec<Improved> = self
            .session_bests(Some(&f), Some(&t))?
            .into_iter()
            .filter(|(_, s)| s.len() >= 2 * END_SESSIONS && (s[s.len() - 1].date - s[0].date).num_days() >= MIN_SPREAD_DAYS)
            .filter_map(|(ex, s)| Some(Improved { exercise_id: ex, name: name(ex), change: matched_change(&s[..END_SESSIONS], &s[s.len() - END_SESSIONS..])?.change }))
            .filter(|i| i.change >= 0.01)
            .collect();
        improved.sort_by(|a, b| b.change.total_cmp(&a.change).then(a.name.cmp(&b.name)));
        improved.truncate(5);

        let (strongest, strongest_missing) = self.strongest(from, to)?;
        // A set can beat several records at once; it's one moment.
        let prs = self.conn().query_row(
            "SELECT count(DISTINCT workout_exercise_id) FROM pr_event WHERE substr(achieved_at, 1, 10) BETWEEN ?1 AND ?2",
            params![f, t],
            |r| r.get::<_, i64>(0),
        )? as usize;

        let mut cardio = CardioTotals::default();
        let mut kinds: BTreeMap<String, usize> = BTreeMap::new();
        for c in self.cardio_sessions()?.iter().filter(|c| c.at.get(..10).is_some_and(|d| d >= f.as_str() && d <= t.as_str())) {
            cardio.sessions += 1;
            cardio.duration_s += c.duration_s.unwrap_or(0.0);
            cardio.distance_m += c.distance_m.unwrap_or(0.0);
            cardio.months[c.at[5..7].parse::<usize>().unwrap_or(1).clamp(1, 12) - 1] += 1;
            *kinds.entry(c.name.clone()).or_default() += 1;
        }
        cardio.kinds = kinds.into_iter().collect();
        cardio.kinds.sort_by_key(|k| std::cmp::Reverse(k.1));
        cardio.kinds.truncate(5);
        Ok(YearRecap {
            year,
            years,
            totals,
            before: (before.workouts > 0).then_some(before),
            months,
            before_months,
            trained: trained.into_iter().map(|(d, kg)| (d.to_string(), kg)).collect(),
            off: from.iter_days().take_while(|d| *d <= to).filter(|d| off.contains(*d)).map(|d| d.to_string()).collect(),
            weekdays,
            longest_streak: longest,
            days_off: off.days_in(from, to),
            prs,
            strongest,
            strongest_missing,
            improved,
            favorites,
            muscles: self.muscle_sets(Some(&f), Some(&t))?.into_iter().map(|m| (m.muscle_id, m.sets)).collect(),
            cardio,
        })
    }

    /// The best set of each free-weight lift from `from` to `to`, by percentile.
    fn strongest(&self, from: NaiveDate, to: NaiveDate) -> Result<(Vec<Strongest>, Option<&'static str>)> {
        if let Err(missing) = self.who(to)? {
            return Ok((vec![], Some(missing)));
        }
        let formula = self.formula()?;
        // Estimated 1RM, weight, reps, day.
        let mut best: HashMap<i64, (f64, f64, i64, NaiveDate)> = HashMap::new();
        for s in self.work_sets(None, Some(&from.to_string()), Some(&to.to_string()))? {
            let (Some(ex), Some(w), Some(r)) = (s.exercise_id, s.weight_kg, s.reps) else { continue };
            if s.set_type == "warmup" || r > MAX_REPS {
                continue;
            }
            let (Some(e), Ok(d)) = (e1rm(w, r, formula), NaiveDate::parse_from_str(&s.at[..10], "%Y-%m-%d")) else { continue };
            if best.get(&ex).is_none_or(|b| e > b.0) {
                best.insert(ex, (e, w, r, d));
            }
        }
        // The same age groups as "How you compare", if you chose some there.
        let ages: Vec<f64> = self.setting("compare_ages")?.unwrap_or_default().split(',').filter_map(|a| a.parse().ok()).collect();
        let mut out: Vec<(f64, Strongest)> = Vec::new();
        for e in self.list_exercises(true)? {
            let Some(&(top, weight_kg, reps, date)) = best.get(&e.id) else { continue };
            if matches!(e.equipment.as_deref(), Some("machine" | "cable")) {
                continue;
            }
            let Ok(mut who) = self.who(date)? else { continue };
            who.ages = ages.clone();
            let Some((value, r)) = against_competitors(&e, &who, top) else { continue };
            let (Some(percentile), Some(tier)) = (r.ranks[0], r.tier_of[0]) else { continue };
            let Some(median) = r.points.iter().find(|p| p.0 == 50.0).map(|p| p.1).filter(|m| *m > 0.0) else { continue };
            let limits = (r.points[0].0, r.points[r.points.len() - 1].0);
            out.push((
                value / median,
                Strongest { exercise_id: e.id, name: e.name, weight_kg, reps, date: date.to_string(), percentile, limits, tier: r.tiers[tier].0.clone(), rough: r.rough },
            ));
        }
        // Lifts past the end of the table share its last percentile, so the ratio decides.
        out.sort_by(|a, b| b.1.percentile.total_cmp(&a.1.percentile).then(b.0.total_cmp(&a.0)));
        out.truncate(5);
        Ok((out.into_iter().map(|x| x.1).collect(), None))
    }

    /// The totals, and the date and weight moved of each workout.
    fn year_totals(&self, from: NaiveDate, to: NaiveDate) -> Result<(YearTotals, Vec<(NaiveDate, f64)>)> {
        let mut out = YearTotals::default();
        let mut dates = Vec::new();
        for w in self.workout_series()? {
            let Ok(d) = NaiveDate::parse_from_str(&w.at[..10], "%Y-%m-%d") else { continue };
            if d >= from && d <= to {
                out.workouts += 1;
                out.duration_s += w.duration_s.unwrap_or(0);
                out.volume_kg += w.volume_kg;
                out.sets += w.sets;
                dates.push((d, w.volume_kg));
            }
        }
        out.days = dates.iter().map(|d| d.0).collect::<BTreeSet<_>>().len();
        out.reps = self.work_sets(None, Some(&from.to_string()), Some(&to.to_string()))?.iter().filter_map(|s| s.reps).sum();
        Ok((out, dates))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_year_adds_up() {
        let mut db = Db::open_in_memory().unwrap();
        let bench = db.exercise_id("bench-press-barbell").unwrap().unwrap();
        let leg_press = db.exercise_id("leg-press").unwrap().unwrap();
        let d = |s: &str| NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap();
        let log = |date: NaiveDate, kg: f64| {
            let c = db.conn();
            c.execute("INSERT INTO workout (name, started_at_local, duration_s, finished) VALUES ('W', ?1, 3600, 1)", [format!("{date} 08:00:00")]).unwrap();
            let w = c.last_insert_rowid();
            for (i, (ex, kg)) in [(bench, kg), (leg_press, 2.0 * kg)].into_iter().enumerate() {
                c.execute("INSERT INTO workout_exercise (workout_id, position, source_name, exercise_id) VALUES (?1, ?2, 'x', ?3)", params![w, i as i64, ex]).unwrap();
                c.execute("INSERT INTO workout_set (workout_exercise_id, position, set_type, weight_kg, reps, completed) VALUES (?1, 0, 'normal', ?2, 5, 1)", params![c.last_insert_rowid(), kg]).unwrap();
            }
        };
        log(d("2025-02-03"), 80.0);
        log(d("2025-12-29"), 80.0); // after 1 Dec, so not in a fair comparison
        // Twelve Mondays from 5 January, a week missed after the sixth.
        for i in 0..12 {
            log(d("2026-01-05") + Duration::days(7 * (i + i64::from(i >= 6))), 90.0 + i as f64);
        }
        db.rebuild_prs().unwrap();
        let r = db.year_recap(2026, d("2026-12-01")).unwrap();
        assert_eq!(r.totals, YearTotals { workouts: 12, days: 12, duration_s: 43200, volume_kg: (90..102).map(f64::from).sum::<f64>() * 15.0, sets: 24, reps: 120 });
        assert_eq!(r.before.as_ref().map(|b| b.workouts), Some(1));
        assert_eq!((r.years.as_slice(), r.longest_streak, r.weekdays[0]), (&[2026, 2025][..], 6, 12));
        assert_eq!((r.before_months[1], r.before_months[11], r.trained.len()), (1, 1, 12));
        assert_eq!((r.trained[0].0.as_str(), r.trained[0].1), ("2026-01-05", 90.0 * 15.0));
        assert_eq!((r.strongest.len(), r.strongest_missing), (0, Some("profile")));
        assert!((r.improved[0].change - (101.0 / 93.0 - 1.0)).abs() < 1e-9);
        assert_eq!(r.months[..4], [4, 3, 5, 0]);

        db.save_time_off(&crate::time_off::TimeOff { id: None, kind: "sick".into(), start_date: "2026-02-16".into(), end_date: Some("2026-02-20".into()) }).unwrap();
        let r = db.year_recap(2026, d("2026-12-01")).unwrap();
        assert_eq!((r.longest_streak, r.days_off), (12, 5));
        assert_eq!((r.off.len(), r.off[0].as_str()), (5, "2026-02-16"));
        // A year without workouts is empty, not an error.
        assert_eq!(db.year_recap(2020, d("2026-12-01")).unwrap().totals, YearTotals::default());
    }

    #[test]
    fn strongest_lifts_need_not_be_records() {
        let mut db = Db::open_in_memory().unwrap();
        let d = |s: &str| NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap();
        let log = |db: &Db, date: &str, slug: &str, kg: f64, reps: i64| {
            let ex = db.exercise_id(slug).unwrap().unwrap();
            let c = db.conn();
            c.execute("INSERT INTO workout (name, started_at_local, finished) VALUES ('W', ?1, 1)", [format!("{date} 08:00:00")]).unwrap();
            c.execute("INSERT INTO workout_exercise (workout_id, position, source_name, exercise_id) VALUES (?1, 0, 'x', ?2)", params![c.last_insert_rowid(), ex]).unwrap();
            c.execute("INSERT INTO workout_set (workout_exercise_id, position, set_type, weight_kg, reps, completed) VALUES (?1, 0, 'normal', ?2, ?3, 1)", params![c.last_insert_rowid(), kg, reps]).unwrap();
        };
        // The all-time best bench was last year; this year's best is 130 × 5.
        log(&db, "2025-06-01", "bench-press-barbell", 150.0, 5);
        log(&db, "2026-03-01", "bench-press-barbell", 130.0, 5);
        log(&db, "2026-04-01", "bench-press-barbell", 132.0, 1);
        log(&db, "2026-04-01", "bench-press-barbell", 80.0, 20);
        // Heavier, but further down among its lifters.
        log(&db, "2026-03-02", "deadlift-barbell", 160.0, 5);
        // Two lifts below the end of the table: the one nearer the median goes first.
        log(&db, "2026-03-03", "squat-barbell", 40.0, 5);
        log(&db, "2026-03-03", "front-squat-barbell", 50.0, 5);
        log(&db, "2026-03-04", "leg-press", 400.0, 5);
        db.rebuild_prs().unwrap();
        db.set_setting("sex", "male").unwrap();
        db.set_setting("birth_year", "1991").unwrap();
        assert_eq!(db.year_recap(2026, d("2026-12-01")).unwrap().strongest_missing, Some("bodyweight"));
        db.conn().execute("INSERT INTO bodyweight (measured_at_local, weight_kg, source) VALUES ('2026-03-01 08:00:00', 85.0, 'manual')", []).unwrap();
        let s = db.year_recap(2026, d("2026-12-01")).unwrap().strongest;
        let names: Vec<&str> = s.iter().map(|x| x.name.as_str()).collect();
        assert_eq!(names, ["Bench Press (Barbell)", "Deadlift (Barbell)", "Front Squat (Barbell)", "Squat (Barbell)"]);
        assert_eq!((s[0].weight_kg, s[0].reps, s[0].date.as_str()), (130.0, 5, "2026-03-01"));
        assert!(s[0].percentile > s[1].percentile && s[2].percentile == s[3].percentile && s[3].percentile == s[3].limits.0);
    }
}
