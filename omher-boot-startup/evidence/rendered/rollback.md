# Rollback notes — omher-boot-startup

Task: `OMH-OmherBoot`  |  Account: `NUC1\skyla`  |  Bind: `127.0.0.1:8797`

> Backup note: install backs up `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\omher.cmd` and any existing task XML export to `C:\ProgramData\omher\backup\` before the change. Never modify Winlogon AutoAdminLogon (it must stay 0).

1. **RB-01 — Disable the scheduled task**

   ```
   schtasks.exe /Change /TN "OMH-OmherBoot" /DISABLE
   ```

2. **RB-02 — Stop the running task and its launcher tree**

   ```
   schtasks.exe /End /TN "OMH-OmherBoot"
   ```

3. **RB-03 — Delete the scheduled task**

   ```
   schtasks.exe /Delete /TN "OMH-OmherBoot" /F
   ```

4. **RB-04 — Remove the remote env file**

   ```
   powershell.exe -NoProfile -Command Remove-Item -LiteralPath "C:\ProgramData\omher\remote.env" -Force
   ```

5. **RB-05 — Remove the boot plan file**

   ```
   powershell.exe -NoProfile -Command Remove-Item -LiteralPath "C:\ProgramData\omher\boot-plan.json" -Force
   ```

6. **RB-06 — Restore the pre-change backup (Startup folder omher.cmd and prior task XML export)**

   ```
   powershell.exe -NoProfile -Command if (Test-Path -LiteralPath "C:\ProgramData\omher\backup") { Copy-Item -LiteralPath "C:\ProgramData\omher\backup\omher.cmd" -Destination "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup\omher.cmd" -Force; if (Test-Path -LiteralPath "C:\ProgramData\omher\backup\OMH-OmherBoot.xml") { schtasks.exe /Create /TN "OMH-OmherBoot" /XML "C:\ProgramData\omher\backup\OMH-OmherBoot.xml" /F } }
   ```

7. **RB-07 — Verify rollback: task gone, no listener on the bind address, Winlogon AutoAdminLogon still 0**

   ```
   schtasks.exe /Query /TN "OMH-OmherBoot" & netstat.exe -ano | findstr "127.0.0.1:8797" & reg.exe query "HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon" /v AutoAdminLogon
   ```

