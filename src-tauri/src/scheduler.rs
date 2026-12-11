use std::str::FromStr;
use std::time::Duration;

use chrono::{DateTime, Local, NaiveTime, TimeDelta, TimeZone, Utc};
use cron::Schedule;
use serde_json::json;
use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;

use crate::agent;
use crate::db;
use crate::models::{Routine, RoutineRun};
use crate::state::AppState;

pub fn compute_next_run(
    schedule_type: &str,
    schedule_value: &str,
    from_utc: DateTime<Utc>,
) -> Result<Option<String>, String> {
    match schedule_type {
        "interval" => {
            let mins: i64 = schedule_value
                .trim()
                .parse()
                .map_err(|_| "Interval must be a positive number of minutes".to_string())?;
            if mins < 1 {
                return Err("Interval must be at least 1 minute".into());
            }
            let next = from_utc + TimeDelta::minutes(mins);
            Ok(Some(next.to_rfc3339()))
        }
        "daily" => {
            let time = NaiveTime::parse_from_str(schedule_value.trim(), "%H:%M")
                .map_err(|_| "Daily schedule must use HH:MM (24-hour) format".to_string())?;
            let local_now = from_utc.with_timezone(&Local);
            let today_dt = local_now.date_naive().and_time(time);
            let candidate_local = Local
                .from_local_datetime(&today_dt)
                .earliest()
                .ok_or_else(|| "Invalid local time".to_string())?;
            let next_local = if candidate_local > local_now {
                candidate_local
            } else {
                let tomorrow = local_now.date_naive() + TimeDelta::days(1);
                Local
                    .from_local_datetime(&tomorrow.and_time(time))
                    .earliest()
                    .ok_or_else(|| "Invalid local time".to_string())?
            };
            Ok(Some(next_local.with_timezone(&Utc).to_rfc3339()))
        }
        "cron" => {
            let expr = normalize_cron_expr(schedule_value)?;
            let sched = Schedule::from_str(&expr)
                .map_err(|e| format!("Invalid cron expression '{schedule_value}': {e}"))?;
            let next = sched
                .after(&from_utc)
                .next()
                .ok_or_else(|| "Cron expression has no upcoming fire time".to_string())?;
            Ok(Some(next.to_rfc3339()))
        }
        other => Err(format!("Unknown schedule type: {other}")),
    }
}

fn normalize_cron_expr(raw: &str) -> Result<String, String> {
    let parts: Vec<&str> = raw.split_whitespace().collect();
    match parts.len() {
        5 => Ok(format!("0 {}", parts.join(" "))),
        6 | 7 => Ok(parts.join(" ")),
        _ => Err("Cron expression must have 5 fields (min hour dom mon dow) or 6 fields (sec min hour dom mon dow)".into()),
    }
}

pub fn start_scheduler(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(20));
        loop {
            interval.tick().await;
            let state = app.state::<AppState>();
            let now = Utc::now();

            let due_routines: Vec<Routine> = {
                let Ok(conn) = state.db.lock() else {
                    continue;
                };
                let Ok(all) = db::list_routines(&conn) else {
                    continue;
                };
                all.into_iter()
                    .filter(|r| {
                        if !r.enabled {
                            return false;
                        }
                        match r.next_run_at.as_deref() {
                            Some(ts) => DateTime::parse_from_rfc3339(ts)
                                .map(|dt| dt.with_timezone(&Utc) <= now)
                                .unwrap_or(true),
                            None => true,
                        }
                    })
                    .collect()
            };

            for routine in due_routines {
                let is_busy = state
                    .active_runs
                    .lock()
                    .map(|m| m.contains_key(&routine.bot_id))
                    .unwrap_or(false);
                if is_busy {
                    continue;
                }

                // Update next_run_at immediately so it won't double-fire
                let next_run = compute_next_run(&routine.schedule_type, &routine.schedule_value, now)
                    .ok()
                    .flatten();
                if let Ok(conn) = state.db.lock() {
                    let _ = db::update_routine_run_times(
                        &conn,
                        &routine.id,
                        &now.to_rfc3339(),
                        next_run.as_deref(),
                    );
                }

                let app_clone = app.clone();
                tauri::async_runtime::spawn(async move {
                    execute_routine_now(app_clone, routine).await;
                });
            }
        }
    });
}

pub async fn execute_routine_now(app: AppHandle, routine: Routine) {
    let state = app.state::<AppState>();
    let run_id = Uuid::new_v4().to_string();
    let run = RoutineRun {
        id: run_id.clone(),
        routine_id: routine.id.clone(),
        bot_id: routine.bot_id.clone(),
        status: "running".into(),
        summary: String::new(),
        started_at: db::now_iso(),
        finished_at: None,
    };
    if let Ok(conn) = state.db.lock() {
        let _ = db::insert_routine_run(&conn, &run);
    }
    let _ = app.emit("routine:updated", json!({ "routineId": routine.id }));

    let outcome = agent::run_bot_turn(
        app.clone(),
        &state,
        routine.bot_id.clone(),
        routine.prompt.clone(),
        Some(routine.id.clone()),
    )
    .await;

    match outcome {
        Ok(msg) => {
            let summary: String = msg.content.chars().take(280).collect();
            if let Ok(conn) = state.db.lock() {
                let _ = db::finish_routine_run(&conn, &run_id, "completed", &summary);
            }
            agent::send_notification_if_enabled(
                &app,
                &state,
                &format!("Routine '{}' finished", routine.name),
                &summary,
            );
        }
        Err(err) => {
            if let Ok(conn) = state.db.lock() {
                let _ = db::finish_routine_run(&conn, &run_id, "error", &err);
            }
        }
    }

    let _ = app.emit("routine:updated", json!({ "routineId": routine.id }));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_interval_daily_and_cron() {
        let base = Utc::now();
        let next_iv = compute_next_run("interval", "15", base).unwrap().unwrap();
        let parsed = DateTime::parse_from_rfc3339(&next_iv).unwrap().with_timezone(&Utc);
        assert!((parsed - base).num_minutes() >= 14);

        let next_daily = compute_next_run("daily", "09:30", base).unwrap();
        assert!(next_daily.is_some());

        let next_cron = compute_next_run("cron", "0 9 * * 1-5", base).unwrap();
        assert!(next_cron.is_some());

        assert!(compute_next_run("cron", "bad cron", base).is_err());
    }
}
