//! A year of training in numbers, for the swipeable recap.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use chrono::{Datelike, Duration, NaiveDate};
use rusqlite::params;
use serde::Serialize;

use crate::Result;
use crate::db::Db;
use crate::stats::week_start;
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

#[derive(Debug, Clone, Serialize)]
pub struct TopSet {
    pub exercise_id: i64,
    pub name: String,
    pub weight_kg: f64,
    pub reps: i64,
    pub date: String,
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
}

#[derive(Debug, Clone, Serialize)]
pub struct YearRecap {
    pub year: i32,
    /// Years with a workout, newest first.
    pub years: Vec<i32>,
    pub totals: YearTotals,
    /// The year before, up to the same day if this year isn't over. `None` without workouts then.
    pub before: Option<YearTotals>,
    /// Workouts in each month.
    pub months: [usize; 12],
    /// Workouts on each weekday, Monday first.
    pub weekdays: [usize; 7],
    pub longest_streak: usize,
    pub days_off: i64,
    pub prs: usize,
    /// The heaviest set that was a weight record, on a barbell if there is one.
    pub heaviest: Option<TopSet>,
    /// Most improved first (up to 3).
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
        let (before, _) = self.year_totals(day(year - 1, 1, 1), day(year - 1, to.month(), to.day()))?;

        let (mut months, mut weekdays) = ([0; 12], [0; 7]);
        for d in &dates {
            months[d.month0() as usize] += 1;
            weekdays[d.weekday().num_days_from_monday() as usize] += 1;
        }
        let mut stmt = self.conn().prepare("SELECT DISTINCT CAST(substr(started_at_local, 1, 4) AS INTEGER) FROM workout WHERE finished = 1 ORDER BY 1 DESC")?;
        let years: Vec<i32> = stmt.query_map([], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?;

        let off = self.off()?;
        let weeks: BTreeSet<NaiveDate> = dates.iter().map(|d| week_start(*d)).collect();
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
        improved.truncate(3);

        let heaviest = self
            .conn()
            .prepare(
                "SELECT e.id, e.name, s.weight_kg, s.reps, substr(p.achieved_at, 1, 10) FROM pr_event p
                 JOIN workout_set s ON s.id = p.set_id JOIN exercise e ON e.id = p.exercise_id
                 WHERE p.kind = 'weight' AND e.kind = 'weight_reps' AND s.weight_kg > 0 AND s.reps > 0
                   AND substr(p.achieved_at, 1, 10) BETWEEN ?1 AND ?2
                 ORDER BY e.equipment IS 'barbell' DESC, s.weight_kg DESC, p.achieved_at LIMIT 1",
            )?
            .query_map(params![f, t], |r| Ok(TopSet { exercise_id: r.get(0)?, name: r.get(1)?, weight_kg: r.get(2)?, reps: r.get(3)?, date: r.get(4)? }))?
            .next()
            .transpose()?;
        // A set can beat several records at once; it's one moment.
        let prs = self.conn().query_row(
            "SELECT count(DISTINCT workout_exercise_id) FROM pr_event WHERE substr(achieved_at, 1, 10) BETWEEN ?1 AND ?2",
            params![f, t],
            |r| r.get::<_, i64>(0),
        )? as usize;

        let mut cardio = CardioTotals::default();
        for c in self.cardio_sessions()?.iter().filter(|c| c.at.get(..10).is_some_and(|d| d >= f.as_str() && d <= t.as_str())) {
            cardio.sessions += 1;
            cardio.duration_s += c.duration_s.unwrap_or(0.0);
            cardio.distance_m += c.distance_m.unwrap_or(0.0);
        }
        Ok(YearRecap {
            year,
            years,
            totals,
            before: (before.workouts > 0).then_some(before),
            months,
            weekdays,
            longest_streak: longest,
            days_off: off.days_in(from, to),
            prs,
            heaviest,
            improved,
            favorites,
            muscles: self.muscle_sets(Some(&f), Some(&t))?.into_iter().map(|m| (m.muscle_id, m.sets)).collect(),
            cardio,
        })
    }

    /// The totals, and the date of each workout.
    fn year_totals(&self, from: NaiveDate, to: NaiveDate) -> Result<(YearTotals, Vec<NaiveDate>)> {
        let mut out = YearTotals::default();
        let mut dates = Vec::new();
        for w in self.workout_series()? {
            let Ok(d) = NaiveDate::parse_from_str(&w.at[..10], "%Y-%m-%d") else { continue };
            if d >= from && d <= to {
                out.workouts += 1;
                out.duration_s += w.duration_s.unwrap_or(0);
                out.volume_kg += w.volume_kg;
                out.sets += w.sets;
                dates.push(d);
            }
        }
        out.days = dates.iter().collect::<BTreeSet<_>>().len();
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
        let h = r.heaviest.as_ref().unwrap();
        assert_eq!((h.exercise_id, h.weight_kg), (bench, 101.0), "a barbell record before a leg press");
        assert!((r.improved[0].change - (101.0 / 93.0 - 1.0)).abs() < 1e-9);
        assert_eq!(r.months[..4], [4, 3, 5, 0]);

        db.save_time_off(&crate::time_off::TimeOff { id: None, kind: "sick".into(), start_date: "2026-02-16".into(), end_date: Some("2026-02-20".into()) }).unwrap();
        let r = db.year_recap(2026, d("2026-12-01")).unwrap();
        assert_eq!((r.longest_streak, r.days_off), (12, 5));
        // A year without workouts is empty, not an error.
        assert_eq!(db.year_recap(2020, d("2026-12-01")).unwrap().totals, YearTotals::default());
    }
}
