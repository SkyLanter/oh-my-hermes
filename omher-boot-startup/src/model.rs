//! StartupPlan: the startup contract for authenticated private omher boot start.

use crate::json::Value;

pub const SCHEMA: &str = "omher-boot-startup/plan/v1";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TriggerKind {
    Boot,
    Logon,
    Time,
    Manual,
}

impl TriggerKind {
    pub fn as_str(self) -> &'static str {
        match self {
            TriggerKind::Boot => "boot",
            TriggerKind::Logon => "logon",
            TriggerKind::Time => "time",
            TriggerKind::Manual => "manual",
        }
    }

    pub fn parse(s: &str) -> Result<Self, String> {
        match s {
            "boot" => Ok(TriggerKind::Boot),
            "logon" => Ok(TriggerKind::Logon),
            "time" => Ok(TriggerKind::Time),
            "manual" => Ok(TriggerKind::Manual),
            _ => Err(format!("unknown trigger_kind: {s}")),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LogonType {
    S4u,
    Password,
    InteractiveToken,
    ServiceAccount,
}

impl LogonType {
    pub fn as_str(self) -> &'static str {
        match self {
            LogonType::S4u => "S4U",
            LogonType::Password => "Password",
            LogonType::InteractiveToken => "InteractiveToken",
            LogonType::ServiceAccount => "ServiceAccount",
        }
    }

    pub fn parse(s: &str) -> Result<Self, String> {
        match s {
            "S4U" => Ok(LogonType::S4u),
            "Password" => Ok(LogonType::Password),
            "InteractiveToken" => Ok(LogonType::InteractiveToken),
            "ServiceAccount" => Ok(LogonType::ServiceAccount),
            _ => Err(format!("unknown logon_type: {s}")),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RunLevel {
    LeastPrivilege,
    HighestAvailable,
}

impl RunLevel {
    pub fn as_str(self) -> &'static str {
        match self {
            RunLevel::LeastPrivilege => "LeastPrivilege",
            RunLevel::HighestAvailable => "HighestAvailable",
        }
    }

    pub fn parse(s: &str) -> Result<Self, String> {
        match s {
            "LeastPrivilege" => Ok(RunLevel::LeastPrivilege),
            "HighestAvailable" => Ok(RunLevel::HighestAvailable),
            _ => Err(format!("unknown run_level: {s}")),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AccessMode {
    CloudflareAccess,
    Off,
    None,
}

impl AccessMode {
    pub fn as_str(self) -> &'static str {
        match self {
            AccessMode::CloudflareAccess => "cloudflare-access",
            AccessMode::Off => "off",
            AccessMode::None => "none",
        }
    }

    pub fn parse(s: &str) -> Result<Self, String> {
        match s {
            "cloudflare-access" => Ok(AccessMode::CloudflareAccess),
            "off" => Ok(AccessMode::Off),
            "none" => Ok(AccessMode::None),
            _ => Err(format!("unknown access_mode: {s}")),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExposureKind {
    CloudflareTunnel,
    TailscaleServe,
    TailscaleFunnel,
    None,
}

impl ExposureKind {
    pub fn as_str(self) -> &'static str {
        match self {
            ExposureKind::CloudflareTunnel => "cloudflare-tunnel",
            ExposureKind::TailscaleServe => "tailscale-serve",
            ExposureKind::TailscaleFunnel => "tailscale-funnel",
            ExposureKind::None => "none",
        }
    }

    pub fn parse(s: &str) -> Result<Self, String> {
        match s {
            "cloudflare-tunnel" => Ok(ExposureKind::CloudflareTunnel),
            "tailscale-serve" => Ok(ExposureKind::TailscaleServe),
            "tailscale-funnel" => Ok(ExposureKind::TailscaleFunnel),
            "none" => Ok(ExposureKind::None),
            _ => Err(format!("unknown exposure_kind: {s}")),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StartupPlan {
    pub schema: String,
    pub task_name: String,
    pub account: String,
    pub account_is_admin: bool,
    pub account_is_system: bool,
    pub trigger_kind: TriggerKind,
    pub trigger_delay_secs: u32,
    pub trigger_enabled: bool,
    pub logon_type: LogonType,
    pub run_level: RunLevel,
    pub store_password: bool,
    pub auto_login_enabled: bool,
    pub auto_admin_logon: u32,
    pub default_password_present: bool,
    pub omher_exe: String,
    pub node_exe: String,
    pub server_script: String,
    pub working_dir: String,
    pub env_file: String,
    pub env_file_owner_only: bool,
    pub bind_host: String,
    pub web_port: u16,
    pub web_origin: String,
    pub access_mode: AccessMode,
    pub access_team: String,
    pub access_aud: String,
    pub access_verifier_enabled: bool,
    pub exposure_kind: ExposureKind,
    pub public_listener: bool,
    pub inbound_firewall_rule: bool,
    pub phone_token: String,
    pub host_token: String,
    pub tokens_in_argv: bool,
    pub token_file_mode: String,
    pub host_token_in_page: bool,
}

fn req<'a>(v: &'a Value, key: &str) -> Result<&'a Value, String> {
    v.get(key).ok_or_else(|| format!("missing field: {key}"))
}

fn s(v: &Value, key: &str) -> Result<String, String> {
    req(v, key)?
        .as_str()
        .map(str::to_string)
        .ok_or_else(|| format!("field {key} must be a string"))
}

fn b(v: &Value, key: &str) -> Result<bool, String> {
    req(v, key)?
        .as_bool()
        .ok_or_else(|| format!("field {key} must be a boolean"))
}

fn u(v: &Value, key: &str) -> Result<u64, String> {
    req(v, key)?
        .as_u64()
        .ok_or_else(|| format!("field {key} must be an unsigned integer"))
}

impl StartupPlan {
    pub fn from_json(v: &Value) -> Result<StartupPlan, String> {
        let trigger_kind = TriggerKind::parse(&s(v, "trigger_kind")?)?;
        let logon_type = LogonType::parse(&s(v, "logon_type")?)?;
        let run_level = RunLevel::parse(&s(v, "run_level")?)?;
        let access_mode = AccessMode::parse(&s(v, "access_mode")?)?;
        let exposure_kind = ExposureKind::parse(&s(v, "exposure_kind")?)?;
        let port = u(v, "web_port")?;
        let web_port = u16::try_from(port).map_err(|_| "web_port out of u16 range".to_string())?;
        let trigger_delay_secs = u32::try_from(u(v, "trigger_delay_secs")?)
            .map_err(|_| "trigger_delay_secs out of u32 range".to_string())?;
        let auto_admin_logon = u32::try_from(u(v, "auto_admin_logon")?)
            .map_err(|_| "auto_admin_logon out of u32 range".to_string())?;
        Ok(StartupPlan {
            schema: s(v, "schema")?,
            task_name: s(v, "task_name")?,
            account: s(v, "account")?,
            account_is_admin: b(v, "account_is_admin")?,
            account_is_system: b(v, "account_is_system")?,
            trigger_kind,
            trigger_delay_secs,
            trigger_enabled: b(v, "trigger_enabled")?,
            logon_type,
            run_level,
            store_password: b(v, "store_password")?,
            auto_login_enabled: b(v, "auto_login_enabled")?,
            auto_admin_logon,
            default_password_present: b(v, "default_password_present")?,
            omher_exe: s(v, "omher_exe")?,
            node_exe: s(v, "node_exe")?,
            server_script: s(v, "server_script")?,
            working_dir: s(v, "working_dir")?,
            env_file: s(v, "env_file")?,
            env_file_owner_only: b(v, "env_file_owner_only")?,
            bind_host: s(v, "bind_host")?,
            web_port,
            web_origin: s(v, "web_origin")?,
            access_mode,
            access_team: s(v, "access_team")?,
            access_aud: s(v, "access_aud")?,
            access_verifier_enabled: b(v, "access_verifier_enabled")?,
            exposure_kind,
            public_listener: b(v, "public_listener")?,
            inbound_firewall_rule: b(v, "inbound_firewall_rule")?,
            phone_token: s(v, "phone_token")?,
            host_token: s(v, "host_token")?,
            tokens_in_argv: b(v, "tokens_in_argv")?,
            token_file_mode: s(v, "token_file_mode")?,
            host_token_in_page: b(v, "host_token_in_page")?,
        })
    }

    pub fn to_json(&self) -> Value {
        Value::Obj(vec![
            ("schema".into(), Value::Str(self.schema.clone())),
            ("task_name".into(), Value::Str(self.task_name.clone())),
            ("account".into(), Value::Str(self.account.clone())),
            ("account_is_admin".into(), Value::Bool(self.account_is_admin)),
            ("account_is_system".into(), Value::Bool(self.account_is_system)),
            ("trigger_kind".into(), Value::Str(self.trigger_kind.as_str().into())),
            ("trigger_delay_secs".into(), Value::Num(self.trigger_delay_secs as f64)),
            ("trigger_enabled".into(), Value::Bool(self.trigger_enabled)),
            ("logon_type".into(), Value::Str(self.logon_type.as_str().into())),
            ("run_level".into(), Value::Str(self.run_level.as_str().into())),
            ("store_password".into(), Value::Bool(self.store_password)),
            ("auto_login_enabled".into(), Value::Bool(self.auto_login_enabled)),
            ("auto_admin_logon".into(), Value::Num(self.auto_admin_logon as f64)),
            ("default_password_present".into(), Value::Bool(self.default_password_present)),
            ("omher_exe".into(), Value::Str(self.omher_exe.clone())),
            ("node_exe".into(), Value::Str(self.node_exe.clone())),
            ("server_script".into(), Value::Str(self.server_script.clone())),
            ("working_dir".into(), Value::Str(self.working_dir.clone())),
            ("env_file".into(), Value::Str(self.env_file.clone())),
            ("env_file_owner_only".into(), Value::Bool(self.env_file_owner_only)),
            ("bind_host".into(), Value::Str(self.bind_host.clone())),
            ("web_port".into(), Value::Num(self.web_port as f64)),
            ("web_origin".into(), Value::Str(self.web_origin.clone())),
            ("access_mode".into(), Value::Str(self.access_mode.as_str().into())),
            ("access_team".into(), Value::Str(self.access_team.clone())),
            ("access_aud".into(), Value::Str(self.access_aud.clone())),
            ("access_verifier_enabled".into(), Value::Bool(self.access_verifier_enabled)),
            ("exposure_kind".into(), Value::Str(self.exposure_kind.as_str().into())),
            ("public_listener".into(), Value::Bool(self.public_listener)),
            ("inbound_firewall_rule".into(), Value::Bool(self.inbound_firewall_rule)),
            ("phone_token".into(), Value::Str(self.phone_token.clone())),
            ("host_token".into(), Value::Str(self.host_token.clone())),
            ("tokens_in_argv".into(), Value::Bool(self.tokens_in_argv)),
            ("token_file_mode".into(), Value::Str(self.token_file_mode.clone())),
            ("host_token_in_page".into(), Value::Bool(self.host_token_in_page)),
        ])
    }

    pub fn from_json_str(text: &str) -> Result<StartupPlan, String> {
        let v = Value::parse(text)?;
        StartupPlan::from_json(&v)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_value() -> Value {
        Value::parse(
            r#"{
              "schema": "omher-boot-startup/plan/v1",
              "task_name": "OMH-OmherBoot",
              "account": "NUC1\\skyla",
              "account_is_admin": false,
              "account_is_system": false,
              "trigger_kind": "boot",
              "trigger_delay_secs": 30,
              "trigger_enabled": true,
              "logon_type": "S4U",
              "run_level": "LeastPrivilege",
              "store_password": false,
              "auto_login_enabled": false,
              "auto_admin_logon": 0,
              "default_password_present": false,
              "omher_exe": "C:\\Users\\skyla\\AppData\\Local\\omher\\omher.exe",
              "node_exe": "C:\\Program Files\\nodejs\\node.exe",
              "server_script": "C:\\omher\\remote\\server.mjs",
              "working_dir": "C:\\omher",
              "env_file": "C:\\ProgramData\\omher\\remote.env",
              "env_file_owner_only": true,
              "bind_host": "127.0.0.1",
              "web_port": 8797,
              "web_origin": "https://omher.nuc1.test",
              "access_mode": "cloudflare-access",
              "access_team": "nuc1-team.cloudflareaccess.com",
              "access_aud": "aud-omher-nuc1-0001",
              "access_verifier_enabled": true,
              "exposure_kind": "cloudflare-tunnel",
              "public_listener": false,
              "inbound_firewall_rule": false,
              "phone_token": "phone-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
              "host_token": "host-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
              "tokens_in_argv": false,
              "token_file_mode": "0600",
              "host_token_in_page": false
            }"#,
        )
        .unwrap()
    }

    #[test]
    fn round_trips_through_json() {
        let plan = StartupPlan::from_json(&sample_value()).unwrap();
        assert_eq!(plan.trigger_kind, TriggerKind::Boot);
        assert_eq!(plan.logon_type, LogonType::S4u);
        assert_eq!(plan.run_level, RunLevel::LeastPrivilege);
        assert_eq!(plan.access_mode, AccessMode::CloudflareAccess);
        assert_eq!(plan.web_port, 8797);
        let again = StartupPlan::from_json(&plan.to_json()).unwrap();
        assert_eq!(plan, again);
        assert_eq!(plan, StartupPlan::from_json_str(&plan.to_json().to_json()).unwrap_or_else(|_| panic!("parse")));
    }

    #[test]
    fn missing_or_wrong_type_is_error() {
        let mut v = sample_value();
        if let Value::Obj(ref mut pairs) = v {
            pairs.retain(|(k, _)| k != "web_port");
        }
        assert!(StartupPlan::from_json(&v).unwrap_err().contains("web_port"));
        let bad = Value::parse(r#"{"schema": 1}"#).unwrap();
        assert!(StartupPlan::from_json(&bad).is_err());
    }
}
