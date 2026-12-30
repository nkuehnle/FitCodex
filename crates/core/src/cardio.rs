//! Cardio: runs, rides and rows are exercises measured in distance and time. A session is one
//! exercise in a finished workout; its segments (sets) add up. Sessions can also be logged on
//! their own, e.g. a run outside, as a one-exercise workout.

use chrono::NaiveDateTime;
use rusqlite::params;
use serde::{Deserialize, Serialize};

use crate::db::Db;
use crate::Result;

/// One cardio session: totals over its segments.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct CardioSession {
    pub workout_id: i64,
    pub exercise_id: i64,
    pub name: String,
    pub at: String,
    pub distance_m: Option<f64>,
    pub duration_s: Option<f64>,
    pub floors: Option<f64>,
    pub steps: Option<i64>,
    /// Average power, weighted by time.
    pub watts: Option<f64>,
    /// Average over the segments that have one, else the watch's for a workout that was only this.
    pub avg_hr: Option<f64>,
    pub kcal: Option<f64>,
    pub segments: i64,
}

/// A cardio session logged by hand.
#[derive(Debug, Clone, Deserialize)]
pub struct CardioEntry {
    pub exercise_id: i64,
    pub at: String,
    pub distance_m: Option<f64>,
    pub duration_s: Option<f64>,
    #[serde(default)]
    pub floors: Option<f64>,
    #[serde(default)]
    pub steps: Option<i64>,
    #[serde(default)]
    pub watts: Option<f64>,
    pub avg_hr: Option<i64>,
    pub kcal: Option<f64>,
    pub notes: Option<String>,
}

/// Average power over segments of (watts, seconds): weighted by time when they're all timed.
pub(crate) fn average_watts(segments: impl Iterator<Item = (Option<f64>, Option<f64>)>) -> Option<f64> {
    let with: Vec<(f64, Option<f64>)> = segments.filter_map(|(w, t)| Some((w?, t.filter(|t| *t > 0.0)))).collect();
    if with.is_empty() {
        return None;
    }
    let timed = with.iter().all(|(_, t)| t.is_some());
    let (sum, n) = with.iter().map(|(w, t)| (*w, if timed { t.unwrap() } else { 1.0 })).fold((0.0, 0.0), |(s, n), (w, t)| (s + w * t, n + t));
    Some(sum / n)
}

impl Db {
    /// Every finished cardio session (distance + time exercises), oldest first.
    pub fn cardio_sessions(&self) -> Result<Vec<CardioSession>> {
        let mut stmt = self.conn().prepare(
            "SELECT w.id, e.id, e.name, w.started_at_local, sum(s.distance_m), sum(s.duration_s),
                    coalesce(avg(s.avg_hr), CASE WHEN (SELECT count(*) FROM workout_exercise x WHERE x.workout_id = w.id) = 1 THEN w.avg_hr END),
                    sum(s.kcal), count(s.id), sum(s.floors), sum(s.steps),
                    CASE WHEN count(s.watts) = count(CASE WHEN s.watts IS NOT NULL AND s.duration_s > 0 THEN 1 END)
                         THEN sum(s.watts * s.duration_s) / sum(CASE WHEN s.watts IS NOT NULL THEN s.duration_s END)
                         ELSE avg(s.watts) END
             FROM workout w
             JOIN workout_exercise we ON we.workout_id = w.id
             JOIN exercise e ON e.id = we.exercise_id
             JOIN workout_set s ON s.workout_exercise_id = we.id
             WHERE w.finished = 1 AND e.kind = 'distance_duration' AND s.completed = 1 AND s.set_type != 'warmup'
             GROUP BY we.id
             HAVING sum(s.distance_m) > 0 OR sum(s.duration_s) > 0 OR sum(s.floors) > 0 OR sum(s.steps) > 0
             ORDER BY w.started_at_local, we.position",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(CardioSession {
                workout_id: r.get(0)?,
                exercise_id: r.get(1)?,
                name: r.get(2)?,
                at: r.get(3)?,
                distance_m: r.get(4)?,
                duration_s: r.get(5)?,
                avg_hr: r.get(6)?,
                kcal: r.get(7)?,
                segments: r.get(8)?,
                floors: r.get(9)?,
                steps: r.get(10)?,
                watts: r.get(11)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Saves a session done elsewhere as a finished one-exercise workout; returns its id.
    pub fn log_cardio(&mut self, e: &CardioEntry) -> Result<i64> {
        let at = NaiveDateTime::parse_from_str(&e.at, "%Y-%m-%d %H:%M:%S")
            .map_err(|_| crate::Error::Format(format!("bad time {:?}", e.at)))?;
        let tx = self.conn_mut().transaction()?;
        let name: String = tx.query_row("SELECT name FROM exercise WHERE id = ?1", [e.exercise_id], |r| r.get(0))?;
        tx.execute(
            "INSERT INTO workout (name, started_at_local, duration_s, notes, finished) VALUES (?1, ?2, ?3, ?4, 1)",
            params![name, at.format("%Y-%m-%d %H:%M:%S").to_string(), e.duration_s.map(|d| d.round() as i64), e.notes],
        )?;
        let w = tx.last_insert_rowid();
        tx.execute(
            "INSERT INTO workout_exercise (workout_id, position, source_name, exercise_id) VALUES (?1, 0, ?2, ?3)",
            params![w, name, e.exercise_id],
        )?;
        let we = tx.last_insert_rowid();
        tx.execute(
            "INSERT INTO workout_set (workout_exercise_id, position, set_type, distance_m, duration_s, avg_hr, kcal, floors, steps, watts, completed)
             VALUES (?1, 0, 'normal', ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1)",
            params![we, e.distance_m, e.duration_s, e.avg_hr, e.kcal, e.floors, e.steps, e.watts],
        )?;
        tx.commit()?;
        self.rebuild_prs()?;
        Ok(w)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn logged_runs_add_up_and_set_prs() {
        let mut db = Db::open_in_memory().unwrap();
        let run = db.exercise_id("running").unwrap().or(db.exercise_id("running-treadmill").unwrap()).unwrap();
        let entry = |at: &str, d: f64, t: f64| CardioEntry {
            exercise_id: run,
            at: at.into(),
            distance_m: Some(d),
            duration_s: Some(t),
            floors: None,
            steps: None,
            watts: None,
            avg_hr: Some(150),
            kcal: None,
            notes: None,
        };
        db.log_cardio(&entry("2026-11-01 07:00:00", 5000.0, 1800.0)).unwrap();
        let w = db.log_cardio(&entry("2026-11-03 07:00:00", 6000.0, 2000.0)).unwrap();
        let s = db.cardio_sessions().unwrap();
        assert_eq!(s.len(), 2);
        assert_eq!((s[1].distance_m, s[1].duration_s, s[1].avg_hr), (Some(6000.0), Some(2000.0), Some(150.0)));
        let detail = db.workout_detail(w).unwrap().unwrap();
        let mut kinds: Vec<_> = detail.prs.iter().map(|p| p.kind.as_str()).collect();
        kinds.sort();
        assert_eq!(kinds, ["distance", "duration", "pace"]);
    }

    #[test]
    fn machines_keep_their_own_numbers() {
        let mut db = Db::open_in_memory().unwrap();
        let entry = |slug: &str, db: &Db, at: &str| CardioEntry {
            exercise_id: db.exercise_id(slug).unwrap().unwrap(),
            at: at.into(),
            distance_m: None,
            duration_s: Some(1200.0),
            floors: None,
            steps: None,
            watts: None,
            avg_hr: None,
            kcal: None,
            notes: None,
        };
        let e = CardioEntry { floors: Some(60.0), ..entry("stair-climber", &db, "2026-11-01 07:00:00") };
        db.log_cardio(&e).unwrap();
        // Floors with no time still count as a session.
        let e = CardioEntry { floors: Some(72.0), duration_s: None, ..entry("stair-climber", &db, "2026-11-02 07:00:00") };
        let climb = db.log_cardio(&e).unwrap();
        let e = CardioEntry { watts: Some(150.0), ..entry("rowing-machine", &db, "2026-11-03 07:00:00") };
        db.log_cardio(&e).unwrap();
        let e = CardioEntry { watts: Some(165.0), ..entry("rowing-machine", &db, "2026-11-04 07:00:00") };
        let row = db.log_cardio(&e).unwrap();
        let s = db.cardio_sessions().unwrap();
        assert_eq!(s.iter().map(|x| x.floors).collect::<Vec<_>>(), [Some(60.0), Some(72.0), None, None]);
        assert_eq!((s[3].watts, s[3].distance_m), (Some(165.0), None));
        let prs = |db: &Db, w| db.workout_detail(w).unwrap().unwrap().prs.into_iter().map(|p| (p.kind, p.value)).collect::<Vec<_>>();
        assert_eq!(prs(&db, climb), [("floors".to_string(), 72.0)]);
        assert_eq!(prs(&db, row), [("watts".to_string(), 165.0)]);
        // A workout that was only this activity lends it the watch's heart rate.
        db.conn().execute("UPDATE workout SET avg_hr = 141 WHERE id = ?1", [row]).unwrap();
        assert_eq!(db.cardio_sessions().unwrap()[3].avg_hr, Some(141.0));
    }

    #[test]
    fn new_cardio_starts_with_one_segment() {
        let mut db = Db::open_in_memory().unwrap();
        db.conn().execute("INSERT INTO workout (id, name, started_at_local, finished) VALUES (1, 'W', '2026-11-01 18:00:00', 0)", []).unwrap();
        for slug in ["stair-climber", "bench-press-barbell"] {
            let ex = db.exercise_id(slug).unwrap().unwrap();
            db.add_exercise(1, ex).unwrap();
        }
        let sets: Vec<_> = db.workout_detail(1).unwrap().unwrap().exercises.iter().map(|e| e.sets.len()).collect();
        assert_eq!(sets, [1, 3]);
    }

    #[test]
    fn watts_average_by_time() {
        let avg = |x: &[(Option<f64>, Option<f64>)]| average_watts(x.iter().copied());
        assert_eq!(avg(&[(Some(100.0), Some(600.0)), (Some(200.0), Some(200.0)), (None, Some(900.0))]), Some(125.0));
        assert_eq!(avg(&[(Some(100.0), Some(600.0)), (Some(200.0), None)]), Some(150.0));
        assert_eq!(avg(&[(None, Some(60.0))]), None);
    }
}
