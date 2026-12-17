import { execFile } from "node:child_process";
import path from "node:path";

const RULE = "Riftnet calls";
const IN = 1;
const UDP = 17;
const ANY_PROTOCOL = 256;
const BLOCK = 0;
const ALLOW = 1;
const ALL_PROFILES = 0x7fffffff;
const CHECK_MS = 20_000;
const ADMIN_PROMPT_MS = 180_000;

// INVARIANT: the path goes in as base64, so no character in a folder name can end the string and run as code.
const rulesOf = (exe) => `
$ErrorActionPreference = 'Stop'
$exe = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(exe).toString("base64")}'))
$policy = New-Object -ComObject HNetCfg.FwPolicy2
$mine = @($policy.Rules | Where-Object {
  $_.Enabled -and $_.Direction -eq ${IN} -and (${UDP}, ${ANY_PROTOCOL}) -contains $_.Protocol -and
  $_.ApplicationName -and [Environment]::ExpandEnvironmentVariables($_.ApplicationName) -ieq $exe
})
`;

export const checkScript = (exe) => `${rulesOf(exe)}
$blocked = $false
$ruleWouldHelp = $policy.LocalPolicyModifyState -eq 0
foreach ($profile in 1, 2, 4) {
  if (-not ($policy.CurrentProfileTypes -band $profile) -or -not $policy.FirewallEnabled($profile)) { continue }
  if ($policy.BlockAllInboundTraffic($profile)) { $ruleWouldHelp = $false }
  $actions = @($mine | Where-Object { $_.Profiles -band $profile } | ForEach-Object { $_.Action })
  if ($actions -contains ${BLOCK}) { $blocked = $true }
  elseif ($policy.DefaultInboundAction($profile) -eq ${BLOCK} -and $actions -notcontains ${ALLOW}) { $blocked = $true }
}
if ($blocked -and $ruleWouldHelp) { 'blocked' } else { 'ok' }
`;

// WARN: in Windows a block rule beats an allow rule, so Riftnet's own block rules must go off too.
export const allowScript = (exe) => `${rulesOf(exe)}
$mine | Where-Object { $_.Action -eq ${BLOCK} } | ForEach-Object { $_.Enabled = $false }
if (-not ($mine | Where-Object { $_.Name -eq '${RULE}' -and $_.Action -eq ${ALLOW} })) {
  $rule = New-Object -ComObject HNetCfg.FWRule
  $rule.Name = '${RULE}'
  $rule.Description = 'Lets peer-to-peer calls reach Riftnet.'
  $rule.ApplicationName = $exe
  $rule.Protocol = ${UDP}
  $rule.Direction = ${IN}
  $rule.Action = ${ALLOW}
  $rule.Profiles = ${ALL_PROFILES}
  $rule.Enabled = $true
  $policy.Rules.Add($rule)
}
`;

const encoded = (script) => Buffer.from(script, "utf16le").toString("base64");

export const elevated = (shell, script) => `
$ErrorActionPreference = 'Stop'
$p = Start-Process -FilePath '${shell}' -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile', '-NonInteractive', '-EncodedCommand', '${encoded(script)}'
exit $p.ExitCode
`;

const powershell = () =>
  path.join(
    process.env.SystemRoot ?? "C:\\Windows",
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );

function run(script, timeout) {
  return new Promise((resolve, reject) => {
    execFile(
      powershell(),
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded(script)],
      { timeout, windowsHide: true },
      (error, stdout) => {
        if (error) reject(error);
        else resolve(stdout.trim());
      },
    );
  });
}

export function firewallCommands() {
  const exe = process.execPath;
  let fixing = null;

  const blocked = async () =>
    process.platform === "win32" && (await run(checkScript(exe), CHECK_MS)) === "blocked";

  async function allow() {
    if (!(await blocked())) return true;
    try {
      await run(elevated(powershell(), allowScript(exe)), ADMIN_PROMPT_MS);
    } catch (e) {
      console.warn("firewall rule not added", e.code);
      return false;
    }
    return !(await blocked());
  }

  return {
    direct_calls_blocked: blocked,
    direct_calls_allow: () => (fixing ??= allow().finally(() => (fixing = null))),
  };
}
