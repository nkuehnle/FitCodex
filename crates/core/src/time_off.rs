//! Time off from training: sick, travelling, injured or just a break. Those days aren't missed
//! workouts: the schedule pauses, the streak neither grows nor breaks, plateaus don't count them,
//! and the first weights back start lighter.

use chrono::{Duration, NaiveDate};
use rusqlite::params;
use serde::{Deserialize, Serialize};

use crate::db::Db;
use crate::{Error, Result};

/// Fewer days off than this change nothing about the weights you come back to.
pub const LAYOFF_DAYS: i64 = 7;
/// For this long after a layoff, lifts are rebuilding rather than slipping.
pub const REBUILD_DAYS: i64 = 21;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TimeOff {
    pub id: Option<i64>,
    /// "sick" | "travel" | "injured" | "break"
    pub kind: String,
    pub start_date: String,
    /// Last day off; `None` until you're back.
    pub end_date: Option<String>,
}

/// The days off, for asking about dates. Stretches don't overlap; an open one never ends.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Off(Vec<(NaiveDate, NaiveDate, bool)>);

impl Off {
    pub fn contains(&self, d: NaiveDate) -> bool {
        self.0.iter().any(|&(a, b, _)| a <= d && d <= b)
    }

    /// Days off from `a` to `b`, both included.
    pub fn days_in(&self, a: NaiveDate, b: NaiveDate) -> i64 {
        self.0.iter().map(|&(s, e, _)| ((e.min(b) - s.max(a)).num_days() + 1).max(0)).sum()
    }

    /// How much lighter to come back (0.1 = 10 %) after last training on `last` and starting
    /// again on `day`. Strength holds for two or three weeks off, but the first heavy session
    /// after a layoff is the one that hurts; the steps are a choice made here, not from a study.
    pub fn comeback(&self, last: NaiveDate, day: NaiveDate) -> Option<(i64, f64)> {
        let (a, b) = (last + Duration::days(1), day - Duration::days(1));
        let days = self.days_in(a, b);
        let drop = match days {
            ..LAYOFF_DAYS => return None,
            ..14 => 0.05,
            ..28 => 0.10,
            ..56 => 0.15,
            _ => 0.20,
        };
        // Being ill or hurt costs more than a holiday does.
        let unwell = self.0.iter().any(|&(s, e, unwell)| unwell && s <= b && e >= a);
        Some((days, if unwell { drop + 0.05 } else { drop }))
    }

    /// Lifts can't be judged on `day`: still off, or a layoff ended in the last `REBUILD_DAYS`.
    pub fn rebuilding(&self, day: NaiveDate) -> bool {
        self.0.iter().any(|&(a, b, _)| {
            a <= day && b >= day - Duration::days(REBUILD_DAYS) && (b >= day || (b - a).num_days() + 1 >= LAYOFF_DAYS)
        })
    }
}

/// Where you are with time off on a day, for the Workouts tab.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct TimeOffStatus {
    pub current: Option<TimeOff>,
    /// First workout still to come after a layoff: (days off, how much lighter the weights start).
    pub back: Option<(i64, f64)>,
}

fn date(s: &str) -> Result<NaiveDate> {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").map_err(|_| Error::Format(format!("bad date {s:?}")))
}

impl Db {
    /// Oldest first.
    pub fn list_time_off(&self) -> Result<Vec<TimeOff>> {
        let mut stmt = self.conn().prepare_cached("SELECT id, kind, start_date, end_date FROM time_off ORDER BY start_date")?;
        let rows = stmt.query_map([], |r| Ok(TimeOff { id: r.get(0)?, kind: r.get(1)?, start_date: r.get(2)?, end_date: r.get(3)? }))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn off(&self) -> Result<Off> {
        let mut out = Vec::new();
        for t in self.list_time_off()? {
            let end = t.end_date.as_deref().map(date).transpose()?.unwrap_or(NaiveDate::MAX);
            out.push((date(&t.start_date)?, end, matches!(t.kind.as_str(), "sick" | "injured")));
        }
        Ok(Off(out))
    }

    pub fn save_time_off(&mut self, t: &TimeOff) -> Result<i64> {
        if !matches!(t.kind.as_str(), "sick" | "travel" | "injured" | "break") {
            return Err(Error::Format(format!("unknown kind of time off {:?}", t.kind)));
        }
        let start = date(&t.start_date)?;
        let end = t.end_date.as_deref().map(date).transpose()?;
        if end.is_some_and(|e| e < start) {
            return Err(Error::Format("The last day off is before the first one.".into()));
        }
        for o in self.list_time_off()? {
            let (a, b) = (date(&o.start_date)?, o.end_date.as_deref().map(date).transpose()?);
            if o.id != t.id && a <= end.unwrap_or(NaiveDate::MAX) && b.unwrap_or(NaiveDate::MAX) >= start {
                let until = o.end_date.map_or("now".to_string(), |e| e);
                return Err(Error::Format(format!("That overlaps your time off from {} to {until}. Change that one instead.", o.start_date)));
            }
        }
        match t.id {
            Some(id) => {
                self.conn().execute(
                    "UPDATE time_off SET kind = ?2, start_date = ?3, end_date = ?4 WHERE id = ?1",
                    params![id, t.kind, t.start_date, t.end_date],
                )?;
                Ok(id)
            }
            None => {
                self.conn()
                    .execute("INSERT INTO time_off (kind, start_date, end_date) VALUES (?1, ?2, ?3)", params![t.kind, t.start_date, t.end_date])?;
                Ok(self.conn().last_insert_rowid())
            }
        }
    }

    pub fn delete_time_off(&mut self, id: i64) -> Result<()> {
        self.conn().execute("DELETE FROM time_off WHERE id = ?1", [id])?;
        Ok(())
    }

    pub fn time_off_status(&self, today: NaiveDate) -> Result<TimeOffStatus> {
        let day = today.to_string();
        let covers = |t: &TimeOff| t.start_date <= day && t.end_date.as_ref().is_none_or(|e| *e >= day);
        let current = self.list_time_off()?.into_iter().find(covers);
        let last: Option<String> = self.conn().query_row(
            "SELECT max(substr(started_at_local, 1, 10)) FROM workout WHERE finished = 1 AND substr(started_at_local, 1, 10) <= ?1",
            [&day],
            |r| r.get(0),
        )?;
        let back = match last {
            Some(l) if current.is_none() => self.off()?.comeback(date(&l)?, today),
            _ => None,
        };
        Ok(TimeOffStatus { current, back })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(s: &str) -> NaiveDate {
        date(s).unwrap()
    }
    fn off(kind: &str, a: &str, b: Option<&str>) -> TimeOff {
        TimeOff { id: None, kind: kind.into(), start_date: a.into(), end_date: b.map(Into::into) }
    }
    fn workout(db: &Db, day: &str) {
        db.conn().execute("INSERT INTO workout (name, started_at_local, finished) VALUES ('W', ?1, 1)", [format!("{day} 08:00:00")]).unwrap();
    }

    #[test]
    fn stretches_are_checked_and_cannot_overlap() {
        let mut db = Db::open_in_memory().unwrap();
        let id = db.save_time_off(&off("sick", "2026-11-02", Some("2026-11-08"))).unwrap();
        assert!(db.save_time_off(&off("travel", "2026-11-08", None)).unwrap_err().to_string().contains("overlaps"));
        assert!(db.save_time_off(&off("nap", "2026-12-01", None)).is_err());
        assert!(db.save_time_off(&off("sick", "2026-12-02", Some("2026-12-01"))).is_err());
        db.save_time_off(&TimeOff { id: Some(id), ..off("sick", "2026-11-02", Some("2026-11-10")) }).unwrap();
        let o = db.off().unwrap();
        assert!(o.contains(d("2026-11-10")) && !o.contains(d("2026-11-11")));
        assert_eq!(o.days_in(d("2026-11-09"), d("2026-11-20")), 2);
        db.delete_time_off(id).unwrap();
        assert!(db.list_time_off().unwrap().is_empty());
    }

    #[test]
    fn the_longer_you_were_out_the_lighter_you_come_back() {
        let o = |kind: &str, a: &str, b: &str| {
            let mut db = Db::open_in_memory().unwrap();
            db.save_time_off(&off(kind, a, Some(b))).unwrap();
            db.off().unwrap()
        };
        let back = |o: &Off, last: &str, day: &str| o.comeback(d(last), d(day)).map(|(n, x)| (n, (x * 100.0).round()));
        assert_eq!(back(&o("travel", "2026-11-02", "2026-11-06"), "2026-11-01", "2026-11-09"), None);
        assert_eq!(back(&o("travel", "2026-11-02", "2026-11-08"), "2026-11-01", "2026-11-09"), Some((7, 5.0)));
        assert_eq!(back(&o("sick", "2026-11-02", "2026-11-08"), "2026-11-01", "2026-11-09"), Some((7, 10.0)));
        assert_eq!(back(&o("break", "2026-11-02", "2026-11-22"), "2026-11-01", "2026-11-23"), Some((21, 10.0)));
        assert_eq!(back(&o("injured", "2026-09-01", "2026-11-22"), "2026-08-30", "2026-11-23"), Some((83, 25.0)));
        // Trained on the trip: only the days since then count.
        assert_eq!(back(&o("travel", "2026-11-02", "2026-11-15"), "2026-11-12", "2026-11-16"), None);
    }

    #[test]
    fn status_says_off_then_back_then_nothing() {
        let mut db = Db::open_in_memory().unwrap();
        workout(&db, "2026-11-01");
        let id = db.save_time_off(&off("break", "2026-11-02", None)).unwrap();
        let s = db.time_off_status(d("2026-11-10")).unwrap();
        assert_eq!((s.current.unwrap().id, s.back), (Some(id), None));
        db.save_time_off(&TimeOff { id: Some(id), ..off("break", "2026-11-02", Some("2026-11-15")) }).unwrap();
        let s = db.time_off_status(d("2026-11-16")).unwrap();
        assert_eq!((s.current, s.back), (None, Some((14, 0.10))));
        workout(&db, "2026-11-16");
        assert_eq!(db.time_off_status(d("2026-11-17")).unwrap().back, None);
    }

    #[test]
    fn the_streak_waits() {
        let mut db = Db::open_in_memory().unwrap();
        // Mondays: trained 2 and 9 Nov, off the week of the 16th, back on the 23rd.
        for day in ["2026-11-02", "2026-11-09", "2026-11-23"] {
            workout(&db, day);
        }
        let streak = |db: &Db, day: &str| db.streak(d(day)).map(|s| (s.current_weeks, s.longest_weeks)).unwrap();
        assert_eq!(streak(&db, "2026-11-24"), (1, 2));
        db.save_time_off(&off("sick", "2026-11-17", Some("2026-11-20"))).unwrap();
        assert_eq!(streak(&db, "2026-11-24"), (3, 3));
        assert_eq!(streak(&db, "2026-11-30"), (3, 3), "this week isn't over");
        assert_eq!(streak(&db, "2026-12-07"), (0, 3), "a skipped week still breaks it");
    }

    #[test]
    fn first_workout_back_starts_lighter() {
        let mut db = Db::open_in_memory().unwrap();
        let bench = db.exercise_id("bench-press-barbell").unwrap().unwrap();
        workout(&db, "2026-11-01");
        db.conn().execute_batch(&format!(
            "INSERT INTO workout_exercise (id, workout_id, position, source_name, exercise_id, next_intent) VALUES (1, 1, 0, 'Bench', {bench}, 'up');
             INSERT INTO workout_set (workout_exercise_id, position, set_type, weight_kg, reps, completed) VALUES (1, 0, 'normal', 100, 5, 1);
             INSERT INTO workout (id, name, started_at_local, finished) VALUES (2, 'W', '2026-11-16 08:00:00', 0);
             INSERT INTO workout_exercise (workout_id, position, source_name, exercise_id) VALUES (2, 0, 'Bench', {bench});"
        )).unwrap();
        let hint = |db: &Db| db.previous_for_workout(2).unwrap()[0].progression.clone().unwrap();
        assert_eq!(hint(&db).kind, "increase");
        db.save_time_off(&off("travel", "2026-11-02", Some("2026-11-15"))).unwrap();
        let h = hint(&db);
        assert_eq!((h.kind.as_str(), h.weight_kg, h.scale, h.reason.as_str()), ("comeback", 100.0, 0.9, "14 days off"));
    }

    #[test]
    fn lifts_get_time_to_rebuild() {
        let mut db = Db::open_in_memory().unwrap();
        db.save_time_off(&off("break", "2026-11-02", Some("2026-11-15"))).unwrap();
        db.save_time_off(&off("sick", "2026-12-20", Some("2026-12-21"))).unwrap();
        let o = db.off().unwrap();
        assert!(!o.rebuilding(d("2026-11-01")));
        assert!(o.rebuilding(d("2026-11-10")) && o.rebuilding(d("2026-12-06")));
        assert!(!o.rebuilding(d("2026-12-07")));
        assert!(o.rebuilding(d("2026-12-21")) && !o.rebuilding(d("2026-12-22")), "two sick days aren't a layoff");
    }
}
