use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use rusqlite::Connection;
use tokio::sync::{oneshot, watch};

use crate::models::{ApprovalDecision, PendingApproval, SessionMetrics};

pub struct PendingApprovalEntry {
    pub info: PendingApproval,
    pub responder: oneshot::Sender<ApprovalDecision>,
}

pub struct AppState {
    pub db: Mutex<Connection>,
    pub http: reqwest::Client,
    pub app_data_dir: PathBuf,
    pub active_runs: Mutex<HashMap<String, watch::Sender<bool>>>,
    pub pending_approvals: Mutex<HashMap<String, PendingApprovalEntry>>,
    pub session_approved_tools: Mutex<HashSet<(String, String)>>,
    pub session_metrics: Mutex<SessionMetrics>,
}

impl AppState {
    pub fn new(conn: Connection, app_data_dir: PathBuf) -> Self {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(120))
            .user_agent("MichiBot/0.1.0")
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Self {
            db: Mutex::new(conn),
            http,
            app_data_dir,
            active_runs: Mutex::new(HashMap::new()),
            pending_approvals: Mutex::new(HashMap::new()),
            session_approved_tools: Mutex::new(HashSet::new()),
            session_metrics: Mutex::new(SessionMetrics::default()),
        }
    }
}
