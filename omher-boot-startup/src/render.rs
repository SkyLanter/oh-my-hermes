//! Renderers for a StartupPlan: Task Scheduler 1.3 XML, remote.env, page-safe app env,
//! and ordered rollback notes. Every renderer refuses non-compliant plans with the
//! policy findings.

use crate::model::StartupPlan;
use crate::policy::{self, Finding};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RollbackStep {
    pub id: &'static str,
    pub title: String,
    pub command: String,
}

/// XML-escape `& < > " '` in a value.
fn escape_xml(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            c => out.push(c),
        }
    }
    out
}

/// Parent directory of the plan's env_file, keeping Windows backslashes.
/// If there is no `\` separator, returns `"."`.
fn env_dir(plan: &StartupPlan) -> String {
    match plan.env_file.rsplit_once('\\') {
        Some((dir, _)) => dir.to_string(),
        None => ".".to_string(),
    }
}

fn check_or_err(plan: &StartupPlan) -> Result<(), Vec<Finding>> {
    let findings = policy::check(plan);
    if findings.is_empty() {
        Ok(())
    } else {
        Err(findings)
    }
}

pub fn render_task_xml(plan: &StartupPlan) -> Result<String, Vec<Finding>> {
    check_or_err(plan)?;

    let account = escape_xml(&plan.account);
    let working_dir = escape_xml(&plan.working_dir);
    let command = format!("{}\\omher-boot-startup.exe", escape_xml(&plan.working_dir));
    let arguments = escape_xml(&format!("launch --plan \"{}\\boot-plan.json\"", env_dir(plan)));
    let desc = format!(
        "omher-boot-startup: authenticated private omher boot task for plan {}",
        plan.task_name
    );
    let desc = escape_xml(&desc);

    let xml = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
<Task version=\"1.3\" xmlns=\"http://schemas.microsoft.com/windows/2004/02/mit/task\">\n\
  <RegistrationInfo>\n\
    <Description>{desc}</Description>\n\
  </RegistrationInfo>\n\
  <Triggers>\n\
    <BootTrigger>\n\
      <Enabled>true</Enabled>\n\
      <Delay>PT{delay}S</Delay>\n\
    </BootTrigger>\n\
  </Triggers>\n\
  <Principals>\n\
    <Principal id=\"Author\">\n\
      <UserId>{account}</UserId>\n\
      <LogonType>S4U</LogonType>\n\
      <RunLevel>LeastPrivilege</RunLevel>\n\
    </Principal>\n\
  </Principals>\n\
  <Settings>\n\
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>\n\
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>\n\
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>\n\
    <AllowHardTerminate>true</AllowHardTerminate>\n\
    <StartWhenAvailable>false</StartWhenAvailable>\n\
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>\n\
    <IdleSettings>\n\
      <StopOnIdleEnd>true</StopOnIdleEnd>\n\
      <RestartOnIdle>false</RestartOnIdle>\n\
    </IdleSettings>\n\
    <AllowStartOnDemand>true</AllowStartOnDemand>\n\
    <Enabled>true</Enabled>\n\
    <Hidden>false</Hidden>\n\
    <RunOnlyIfIdle>false</RunOnlyIfIdle>\n\
    <DisallowStartOnRemoteAppSession>false</DisallowStartOnRemoteAppSession>\n\
    <UseUnifiedSchedulingEngine>true</UseUnifiedSchedulingEngine>\n\
    <WakeToRun>false</WakeToRun>\n\
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>\n\
    <Priority>7</Priority>\n\
    <RestartOnFailure>\n\
      <Interval>PT1M</Interval>\n\
      <Count>3</Count>\n\
    </RestartOnFailure>\n\
  </Settings>\n\
  <Actions Context=\"Author\">\n\
    <Exec>\n\
      <Command>{command}</Command>\n\
      <Arguments>{arguments}</Arguments>\n\
      <WorkingDirectory>{working_dir}</WorkingDirectory>\n\
    </Exec>\n\
  </Actions>\n\
</Task>\n",
        desc = desc,
        delay = plan.trigger_delay_secs,
        account = account,
        command = command,
        arguments = arguments,
        working_dir = working_dir,
    );
    Ok(xml)
}

pub fn render_env_file(plan: &StartupPlan) -> Result<String, Vec<Finding>> {
    check_or_err(plan)?;
    let mut out = String::new();
    out.push_str(&format!("OMHER_WEB_ORIGIN={}\n", plan.web_origin));
    out.push_str(&format!("OMHER_WEB_PORT={}\n", plan.web_port));
    out.push_str(&format!("OMHER_DIST={}\\dist\n", plan.working_dir));
    out.push_str(&format!("OMHER_ACCESS_TEAM={}\n", plan.access_team));
    out.push_str(&format!("OMHER_ACCESS_AUD={}\n", plan.access_aud));
    out.push_str(&format!("OMHER_PHONE_TOKEN={}\n", plan.phone_token));
    out.push_str(&format!("OMHER_HOST_TOKEN={}\n", plan.host_token));
    Ok(out)
}

pub fn render_page_safe_app_env(plan: &StartupPlan) -> Result<String, Vec<Finding>> {
    check_or_err(plan)?;
    Ok(format!(
        "OMHER_REMOTE_RELAY=ws://127.0.0.1:{}/relay?token={}\n",
        plan.web_port, plan.host_token
    ))
}

pub fn rollback_steps(plan: &StartupPlan) -> Vec<RollbackStep> {
    let tn = &plan.task_name;
    let env_file = &plan.env_file;
    let env_dir = env_dir(plan);
    let boot_plan = format!("{}\\boot-plan.json", env_dir);
    let backup = format!("{}\\backup", env_dir);
    let bind = format!("{}:{}", plan.bind_host, plan.web_port);

    vec![
        RollbackStep {
            id: "RB-01",
            title: "Disable the scheduled task".to_string(),
            command: format!("schtasks.exe /Change /TN \"{}\" /DISABLE", tn),
        },
        RollbackStep {
            id: "RB-02",
            title: "Stop the running task and its launcher tree".to_string(),
            command: format!("schtasks.exe /End /TN \"{}\"", tn),
        },
        RollbackStep {
            id: "RB-03",
            title: "Delete the scheduled task".to_string(),
            command: format!("schtasks.exe /Delete /TN \"{}\" /F", tn),
        },
        RollbackStep {
            id: "RB-04",
            title: "Remove the remote env file".to_string(),
            command: format!(
                "powershell.exe -NoProfile -Command Remove-Item -LiteralPath \"{}\" -Force",
                env_file
            ),
        },
        RollbackStep {
            id: "RB-05",
            title: "Remove the boot plan file".to_string(),
            command: format!(
                "powershell.exe -NoProfile -Command Remove-Item -LiteralPath \"{}\" -Force",
                boot_plan
            ),
        },
        RollbackStep {
            id: "RB-06",
            title: "Restore the pre-change backup (Startup folder omher.cmd and prior task XML export)".to_string(),
            command: format!(
                "powershell.exe -NoProfile -Command if (Test-Path -LiteralPath \"{backup}\") {{ Copy-Item -LiteralPath \"{backup}\\omher.cmd\" -Destination \"$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\omher.cmd\" -Force; if (Test-Path -LiteralPath \"{backup}\\{tn}.xml\") {{ schtasks.exe /Create /TN \"{tn}\" /XML \"{backup}\\{tn}.xml\" /F }} }}",
                backup = backup,
                tn = tn
            ),
        },
        RollbackStep {
            id: "RB-07",
            title: "Verify rollback: task gone, no listener on the bind address, Winlogon AutoAdminLogon still 0".to_string(),
            command: format!(
                "schtasks.exe /Query /TN \"{tn}\" & netstat.exe -ano | findstr \"{bind}\" & reg.exe query \"HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon\" /v AutoAdminLogon",
                tn = tn,
                bind = bind
            ),
        },
    ]
}

pub fn render_rollback(plan: &StartupPlan) -> String {
    let env_dir = env_dir(plan);
    let mut out = String::new();
    out.push_str("# Rollback notes — omher-boot-startup\n\n");
    out.push_str(&format!(
        "Task: `{}`  |  Account: `{}`  |  Bind: `{}:{}`\n\n",
        plan.task_name, plan.account, plan.bind_host, plan.web_port
    ));
    out.push_str(&format!(
        "> Backup note: install backs up `%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\omher.cmd` and any existing task XML export to `{}\\backup\\` before the change. Never modify Winlogon AutoAdminLogon (it must stay 0).\n\n",
        env_dir
    ));
    for (i, step) in rollback_steps(plan).iter().enumerate() {
        out.push_str(&format!("{}. **{} — {}**\n\n", i + 1, step.id, step.title));
        out.push_str("   ```\n");
        out.push_str(&format!("   {}\n", step.command));
        out.push_str("   ```\n\n");
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::StartupPlan;

    fn valid_plan() -> StartupPlan {
        StartupPlan::from_json_str(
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
    fn xml_has_required_markers() {
        let plan = valid_plan();
        let xml = render_task_xml(&plan).expect("valid plan must render");
        assert!(xml.contains("<?xml version=\"1.0\""));
        assert!(xml.contains("<Task version=\"1.3\" xmlns=\"http://schemas.microsoft.com/windows/2004/02/mit/task\">"));
        assert!(xml.contains("<RegistrationInfo>"));
        assert!(xml.contains("<Description>") && xml.contains("omher-boot-startup") && xml.contains("OMH-OmherBoot"));
        assert!(xml.contains("<BootTrigger>"));
        assert!(xml.contains("<Delay>PT30S</Delay>"));
        assert!(xml.contains("<UserId>NUC1\\skyla</UserId>"));
        assert!(xml.contains("<LogonType>S4U</LogonType>"));
        assert!(xml.contains("<RunLevel>LeastPrivilege</RunLevel>"));
        assert!(xml.contains("<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>"));
        assert!(xml.contains("<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>"));
        assert!(xml.contains("<StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>"));
        assert!(xml.contains("<AllowHardTerminate>true</AllowHardTerminate>"));
        assert!(xml.contains("<StartWhenAvailable>false</StartWhenAvailable>"));
        assert!(xml.contains("<RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>"));
        assert!(xml.contains("<IdleSettings>"));
        assert!(xml.contains("<StopOnIdleEnd>true</StopOnIdleEnd>"));
        assert!(xml.contains("<RestartOnIdle>false</RestartOnIdle>"));
        assert!(xml.contains("<AllowStartOnDemand>true</AllowStartOnDemand>"));
        assert!(xml.contains("<Enabled>true</Enabled>"));
        assert!(xml.contains("<Hidden>false</Hidden>"));
        assert!(xml.contains("<RunOnlyIfIdle>false</RunOnlyIfIdle>"));
        assert!(xml.contains("<DisallowStartOnRemoteAppSession>false</DisallowStartOnRemoteAppSession>"));
        assert!(xml.contains("<UseUnifiedSchedulingEngine>true</UseUnifiedSchedulingEngine>"));
        assert!(xml.contains("<WakeToRun>false</WakeToRun>"));
        assert!(xml.contains("<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>"));
        assert!(xml.contains("<Priority>7</Priority>"));
        assert!(xml.contains("<RestartOnFailure>"));
        assert!(xml.contains("<Interval>PT1M</Interval>"));
        assert!(xml.contains("<Count>3</Count>"));
        assert!(xml.contains("<Actions Context=\"Author\">"));
        assert!(xml.contains("<Command>C:\\omher\\omher-boot-startup.exe</Command>"));
        assert!(xml.contains("<Arguments>launch --plan &quot;C:\\ProgramData\\omher\\boot-plan.json&quot;</Arguments>"));
        assert!(xml.contains("<WorkingDirectory>C:\\omher</WorkingDirectory>"));
    }

    #[test]
    fn xml_has_no_logon_trigger_or_password_or_tokens() {
        let plan = valid_plan();
        let xml = render_task_xml(&plan).unwrap();
        assert!(!xml.contains("<LogonTrigger>"));
        assert!(!xml.contains("<Password>"));
        assert!(!xml.contains("<Password"));
        assert!(!xml.contains("InteractiveToken"));
        assert!(!xml.contains("ServiceAccount"));
        assert!(!xml.contains("HighestAvailable"));
        assert!(!xml.contains(&plan.phone_token), "phone token leaked into XML");
        assert!(!xml.contains(&plan.host_token), "host token leaked into XML");
        assert!(!xml.contains("OMHER_ACCESS=off"));
        assert!(!xml.contains("0.0.0.0"));
    }

    #[test]
    fn xml_escapes_values() {
        assert_eq!(escape_xml("a&b<c>d\"e'f"), "a&amp;b&lt;c&gt;d&quot;e&apos;f");
    }

    #[test]
    fn env_dir_derivation() {
        let mut plan = valid_plan();
        assert_eq!(env_dir(&plan), "C:\\ProgramData\\omher");
        plan.env_file = "remote.env".to_string();
        assert_eq!(env_dir(&plan), ".");
    }

    #[test]
    fn refuses_non_compliant_plans() {
        // LogonType Password -> PRIV-01 (and store_password true -> PRIV-03)
        let mut p = valid_plan();
        p.logon_type = crate::model::LogonType::Password;
        let err = render_task_xml(&p).expect_err("Password logon must be refused");
        assert!(err.iter().any(|f| f.code == "PRIV-01"), "codes: {:?}", err);
        let err_env = render_env_file(&p).expect_err("Password logon must be refused");
        assert!(err_env.iter().any(|f| f.code == "PRIV-01"));
        assert!(render_page_safe_app_env(&p).is_err());

        // RunLevel HighestAvailable -> PRIV-02
        let mut p = valid_plan();
        p.run_level = crate::model::RunLevel::HighestAvailable;
        let err = render_task_xml(&p).expect_err("HighestAvailable must be refused");
        assert!(err.iter().any(|f| f.code == "PRIV-02"), "codes: {:?}", err);

        // auto_login_enabled true -> AUTO-01
        let mut p = valid_plan();
        p.auto_login_enabled = true;
        let err = render_task_xml(&p).expect_err("auto login must be refused");
        assert!(err.iter().any(|f| f.code == "AUTO-01"), "codes: {:?}", err);
        let err_env = render_env_file(&p).expect_err("auto login must be refused");
        assert!(err_env.iter().any(|f| f.code == "AUTO-01"));
    }

    #[test]
    fn env_file_has_exact_lines_in_order() {
        let plan = valid_plan();
        let env = render_env_file(&plan).unwrap();
        assert!(!env.contains('\r'));
        assert!(env.ends_with('\n'));
        let lines: Vec<&str> = env.lines().collect();
        assert_eq!(
            lines,
            vec![
                "OMHER_WEB_ORIGIN=https://omher.nuc1.test",
                "OMHER_WEB_PORT=8797",
                "OMHER_DIST=C:\\omher\\dist",
                "OMHER_ACCESS_TEAM=nuc1-team.cloudflareaccess.com",
                "OMHER_ACCESS_AUD=aud-omher-nuc1-0001",
                "OMHER_PHONE_TOKEN=phone-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
                "OMHER_HOST_TOKEN=host-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
            ]
        );
        assert!(!env.contains("OMHER_ACCESS=off"));
    }

    #[test]
    fn page_safe_app_env_is_single_relay_line() {
        let plan = valid_plan();
        let env = render_page_safe_app_env(&plan).unwrap();
        assert!(env.ends_with('\n'));
        let lines: Vec<&str> = env.lines().collect();
        assert_eq!(lines.len(), 1);
        assert_eq!(
            lines[0],
            "OMHER_REMOTE_RELAY=ws://127.0.0.1:8797/relay?token=host-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
        );
        assert!(env.contains(&plan.host_token));
        assert!(!env.contains(&plan.phone_token));
        assert!(!env.contains(&plan.access_team));
        assert!(!env.contains(&plan.access_aud));
    }

    #[test]
    fn rollback_has_seven_ordered_steps() {
        let plan = valid_plan();
        let steps = rollback_steps(&plan);
        let ids: Vec<&str> = steps.iter().map(|s| s.id).collect();
        assert_eq!(ids, vec!["RB-01", "RB-02", "RB-03", "RB-04", "RB-05", "RB-06", "RB-07"]);
        for s in &steps {
            assert!(!s.title.is_empty());
            assert!(!s.command.is_empty());
        }
        assert_eq!(steps[0].command, "schtasks.exe /Change /TN \"OMH-OmherBoot\" /DISABLE");
        assert_eq!(steps[1].command, "schtasks.exe /End /TN \"OMH-OmherBoot\"");
        assert_eq!(steps[2].command, "schtasks.exe /Delete /TN \"OMH-OmherBoot\" /F");
        assert!(steps[3].command.contains("Remove-Item -LiteralPath \"C:\\ProgramData\\omher\\remote.env\" -Force"));
        assert!(steps[4].command.contains("C:\\ProgramData\\omher\\boot-plan.json"));
        assert!(steps[5].command.contains("C:\\ProgramData\\omher\\backup"));
        assert!(steps[5].command.contains("AutoAdminLogon") || steps[6].command.contains("AutoAdminLogon"));
        assert!(steps[6].command.contains("schtasks.exe /Query /TN \"OMH-OmherBoot\""));
        assert!(steps[6].command.contains("127.0.0.1:8797"));
        assert!(steps[6].command.contains("AutoAdminLogon"));
    }

    #[test]
    fn rollback_markdown_has_header_list_and_backup_note() {
        let plan = valid_plan();
        let md = render_rollback(&plan);
        assert!(md.contains("Rollback notes — omher-boot-startup"));
        assert!(md.contains("%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\omher.cmd"));
        assert!(md.contains("C:\\ProgramData\\omher\\backup\\"));
        for (i, id) in ["RB-01", "RB-02", "RB-03", "RB-04", "RB-05", "RB-06", "RB-07"].iter().enumerate() {
            assert!(md.contains(&format!("{}. **{}", i + 1, id)), "missing numbered step {id}");
        }
        assert!(md.contains("schtasks.exe /Change /TN \"OMH-OmherBoot\" /DISABLE"));
        assert!(md.contains("schtasks.exe /Delete /TN \"OMH-OmherBoot\" /F"));
    }
}
