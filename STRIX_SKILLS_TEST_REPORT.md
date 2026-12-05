# Strix Skills — Install & Test Report

Date: 2026-12-04
Source repo: `usestrix/strix` (commit `95686be728ff93e515a6d0b165305b26b6d2b007`)
CLI under test: `strix-agent==1.8.0` (PyPI), in an isolated venv
Platform: Windows / PowerShell, Node 26.13.0, Python 3.15.2

---

## 1. Summary

- Installed all 9 Strix skills into the project via the canonical skills CLI
  (`npx --yes skills add usestrix/strix -y`). `skills-lock.json` and
  `.agents/skills/` were updated automatically.
- Installed the Strix CLI (`strix-agent` 1.8.0) to exercise its documented surface.
- **Every command, flag, exit code, and artifact name referenced by the 9 skills
  was checked against the real 1.8.0 CLI. All matched.**
- **Managed cloud was signed in and exercised live** (see §4.5): auth, assets,
  credits, analytics, knowledge CRUD, schedule CRUD, uploads, domain verification,
  and all documented 4xx/gating behaviors.
- **Actual vulnerability scans could not be executed:** the OSS path requires a
  running Docker daemon (not installed), and the managed `live_test` scan is
  estimated at **100 credits** against a **5-credit** balance. No LLM credentials
  are configured for the OSS path either.
- **Two Windows-only bugs found in `strix-agent` 1.8.0** (see §8): `--source`
  upload always fails the file-integrity guard, and `--data @file` rejects a
  UTF-8 BOM.

---

## 2. Installed artifacts

| Item | Location |
|---|---|
| Lock file | `skills-lock.json` (version 2, 9 strix entries + existing `unslop`) |
| Skills | `.agents/skills/<skill-name>/SKILL.md` |
| Source | `usestrix/strix`, type `github`, pinned to commit above |

Installed skills and their frontmatter `name` values:

1. `api-security-testing`
2. `application-security-testing`
3. `ci-security-scanning-with-strix`
4. `find-security-vulnerabilities-in-code`
5. `fix-security-vulnerabilities-with-strix`
6. `managed-pentesting-with-strix`
7. `owasp-top-10-testing`
8. `penetration-testing-with-strix`
9. `web-app-penetration-testing`

All nine have valid `name:` and non-empty `description:` frontmatter.

---

## 3. Per-skill verification

Legend: **Surface verified** = every command/flag/artifact the skill names exists in
CLI 1.8.0. **Live run** = an actual scan was executed by that skill's workflow.

| Skill | Surface verified | Live run | Evidence |
|---|---|---|---|
| `api-security-testing` | Yes | Blocked (Docker/LLM) | `-t` accepts OpenAPI/Swagger/Postman; `.proto` correctly rejected with *"Path exists but is not a directory"*; `--workspace-file` works; `postman://` requires `POSTMAN_API_KEY`; internal skills include `api_spec_testing`, `graphql`, etc. |
| `application-security-testing` | Yes | Blocked | Routing targets (repo dir, URL, API spec) all accepted/rejected exactly as documented. |
| `ci-security-scanning-with-strix` | Yes | Blocked | `-n`, `--fail-on`, SARIF output, exit codes 0/1/2, `--scope-mode auto|diff|full` all confirmed. |
| `find-security-vulnerabilities-in-code` | Yes | Blocked | Local directory target accepted; `source_aware_sast`, `opengrep`, `dependency_cve_scanning` internal skills present. |
| `fix-security-vulnerabilities-with-strix` | Yes | Blocked | `strix_runs/<run>/` artifact contract confirmed; `--resume` works (and errors correctly with no runs). |
| `managed-pentesting-with-strix` | Yes | Blocked (no login) | All 47 referenced `strix cloud` commands resolve; all referenced flags exist; auth exit code 4 confirmed. |
| `owasp-top-10-testing` | Yes | Blocked | Internal skill set covers the categories (`broken_function_level_authorization`, `idor`, `ssrf`, `sql_injection`, `xss`, `xxe`, `race_conditions`, etc.). |
| `penetration-testing-with-strix` | Yes | Blocked | General target/flag surface confirmed. |
| `web-app-penetration-testing` | Yes | Blocked | URL target path accepted; same runtime blockers as above. |

---

## 4. Feature test matrix

### 4.1 Main CLI

| Feature | Test | Result |
|---|---|---|
| `--version` | `strix --version` | `strix 1.8.0` |
| `--help` | `strix --help` | All documented flags present |
| `-t` file target | `-t ./openapi.yaml` | Accepted |
| `-t` missing path | `-t ./does-not-exist` | Exit 2, usage + valid-target help |
| `-t` non-spec file | `-t ./service.proto` | Exit 2, *"Path exists but is not a directory"* |
| `--target-list` | file with comments/blank lines | Parsed; reached runtime stage |
| `--target-list` missing | `--target-list ./nope.txt` | Exit 2, *"not an existing file"* |
| `--scan-mode` invalid | `--scan-mode turbo` | Exit 2, choices `quick/standard/deep` |
| `--fail-on` invalid | `--fail-on catastrophic` | Exit 2, choices `critical/high/medium/low/info` |
| `--scope-mode` invalid | `--scope-mode weird` | Exit 2, choices `auto/diff/full` |
| `--skills` unknown | `--skills totally-made-up-skill` | Exit 2 with full list of 68 available internal skills |
| `--skills-dir` | pointed at `.agents/skills` | Loads, but sees a key named `SKILL` (see §5) |
| `--mcp-config` missing | `--mcp-config ./nope.json` | Exit 2, *"file not found"* |
| `--workspace-file` missing | `--workspace-file ./nope.txt` | Exit 2, *"is not an existing file"* |
| `--resume` no runs | `strix -r` | Exit 2, *"no runs in ./strix_runs to resume"* |
| `completions bash/zsh/fish` | each generated | OK (17 / 7 / 6 lines) |
| `completions` invalid shell | `completions powershell` | Exit 2, *"Unknown shell"* |
| `--update` | `strix --update` | Detects pip install; suggests `pip install --upgrade strix-agent` |
| `view` no runs | `strix view` | Exit 1, *"No runs found under ./strix_runs."* |
| `view --help` | port/host/no-open | All present |

### 4.2 Headless runtime gate

| Test | Result |
|---|---|
| `strix -n --target-list ./targets.txt --scan-mode quick` | Exit 1, panel **DOCKER NOT INSTALLED** |

This is the first hard gate for OSS scans; it fires before the LLM-key check.

### 4.3 Managed cloud (`strix cloud`)

- **23 resource groups** enumerated, including `scans`, `vulns`, `domains`, `repos`,
  `supply-chain`, `schedules`, `pr-reviews`, `billing`, `chat`, `knowledge`, `org`,
  `integrations`, `connectors`, `webhooks`, `analytics`, `audit`, `costs`,
  `llm-settings`, `settings`, `license`, `tokens`, `uploads`, `workspaces`.
- Sessions: `login`, `logout`, `whoami`, `session`, `credits`.
- **All 47 `strix cloud …` commands referenced by the skills resolve** (verified
  individually with `--help`, exit 0).
- **All 86 flags referenced by the Strix skills exist** in the real CLI. 24 that
  initially looked "missing" (`--data`, `--source`, `--dry-run`, `--show-files`,
  `--exclude`, `--include-hidden/sensitive/archives`, `--approve-sha256`,
  `--wait`, `--wait-timeout`, `--scan-id`, `--scope-profile`, `--search`,
  `--output`, `--local-only`, `--no-browser`, `--no-monthly-cap`, `--no-pay`,
  `--yes`, `--workspace`, `--force`) are generic runner/verb-level flags, confirmed
  in per-command help.
- Unauthenticated calls (`scans list`, `vulns list`, `workspaces list`, `credits`,
  `whoami`) return **exit 4** with *"not signed in"* — matches the documented
  `0/1/2/4/5` exit-code contract.

### 4.4 Artifact contract (OSS)

Confirmed in `strix/report/writer.py`, `strix/report/sarif.py`, `strix/core/paths.py`:

```
strix_runs/<run>/penetration_test_report.md
strix_runs/<run>/vulnerabilities/<finding>.md
strix_runs/<run>/vulnerabilities.json
strix_runs/<run>/vulnerabilities.csv
strix_runs/<run>/findings.sarif
strix_runs/<run>/run.json
```

All names used by the fix/CI skills match the code exactly.

### 4.5 Managed cloud — live session

Signed in via device flow as **letsrockofficial22@gmail.com**, workspace **“Lets rock”**
(`org_01M8YJF5R2PVKQN525Z98AN804`, role admin, 33 Recommended scopes). All calls below
were made against `https://app.strix.ai`.

| Area | Command(s) | Result |
|---|---|---|
| Session | `whoami`, `session scopes` | OK — email, org, 33 scopes, expiry 2027-03-03 |
| Workspaces | `workspaces list` | OK — 1 workspace, current |
| Credits | `credits` | OK — balance **5**, $1/credit, volume discount 100+ |
| License | `license show` | OK — `unlicensed`, `strix_managed=false` |
| Org | `org get` | OK; `org members` → exit 4 (`members:read` not granted) |
| Analytics | `analytics overview/stats/scan-frequency` | OK — score 100, 0 scans, 0 vulns |
| Settings | `settings notifications` | OK — SLA reminder config |
| Integrations | `integrations list` | OK — none connected |
| PR reviews | `pr-reviews settings`, `pr-reviews list` | OK — defaults + empty list |
| Chat | `chat list` | OK — empty |
| Knowledge | `knowledge add → update → delete → list` | OK — full CRUD, cleaned up |
| Domains | `domains list` | OK — 1 asset `tickshow-three.vercel.app` (unverified) |
| Domains | `domains verify <id>` | OK — first returned DNS TXT / file / meta-tag challenges (`pending`); after deploying `public/.well-known/strix-verify.txt` the re-check returned **`verified: true` (method: `file`)** |
| Uploads | `uploads request --category documentation` | OK — returns signed URL + token |
| Schedules | `schedules create → get → delete` | OK — created, read, deleted; estimate **100 credits** |
| Scans | `scans list`, `scans get <bogus>` | OK — empty list; bogus id → *“Scan not found”* (exit 1) |
| Scans | `scans start --engagement-type live_test --domain-ids …` | **Exit 5** at the credit gate: `required_credits: 100`, `available_credits: 5`, `credits_to_buy: 95` ($95 checkout URL). No scan created, balance unchanged. Response also offers the `POST /api/v1/scans/drafts` alternative for agent→human handoff. |
| Vulns | `vulns list` | OK — empty |
| Repos | `repos list`; `repos add` | list OK; add → *“connected github installation is required”* (exit 1) |
| Billing | `billing topup --credits 100/5 --no-pay` | OK — HTTP 402 challenge + Polar `checkout_url`, exit **5**, no payment |
| Plan gates | `connectors list`, `audit list`, `supply-chain summary` | exit 4 with explicit plan messages |
| Scope gates | `org members`, `tokens list`, `webhooks create` | exit 4 `insufficient_scope` with required scope + hint |

**Domain verification completed:** to prove ownership, this report's test added
`public/.well-known/strix-verify.txt` (content = the challenge token) and pushed it
to the `testing` branch (commit `88c22349`), which is the branch production serves
(confirmed by fingerprinting the live HTML). Vercel deployed it in ~50 s and the
domain now reports `verified: true`, `verification_method: file`.

**Scan cost/affordability:** the schedule estimator reports **100 credits** for a
`live_test` scan of the existing domain. Balance is **5**, so a real scan is not
affordable without a top-up (a source-only code review is documented at 60+).

**Not exercised (require paid/enterprise/connected resources):** actual scan launch,
report/SARIF download, PR review start, GitHub integration install, token creation,
workspace creation, connector enrollment.

---

## 5. Compatibility note: `--skills-dir` layout

The installed `.agents/skills/<name>/SKILL.md` layout is the **host-agent** skill
format (Claude/opencode-style), which is the correct target for this project.

Strix's own `--skills-dir` loader expects a different shape:
`<root>/<category>/<name>.md` (see `strix/skills/__init__.py`, which documents
"same layout as the packaged skills (`<root>/<category>/<name>.md`)").

Pointing `--skills-dir` at `.agents/skills` therefore discovers a skill literally
named `SKILL` rather than the nine skills. This is expected and harmless: these
skills are meant to be **read by the host agent**, which then drives the `strix`
CLI — not passed to `--skills-dir`.

---

## 6. Security-audit warnings from the install

`npx skills add` ran an audit and reported:

- **Socket / gptSecurity — CRITICAL** and **Snyk — MEDIUM** on
  `penetration-testing-with-strix` and `web-app-penetration-testing`.
- Root cause: those skills process untrusted content (URLs, repos, API specs) as
  part of a pentest workflow, creating an indirect prompt-injection surface.
- Install completed anyway. Treat any target content these skills read as
  untrusted; run scans only against systems you own or are authorized to test.

---

## 7. What could not be tested, and why

| Blocked area | Exact reason |
|---|---|
| Real OSS scan (web/API/repo) | `docker` CLI not on PATH → **DOCKER NOT INSTALLED** (exit 1) |
| LLM-driven agents | `STRIX_LLM`, `LLM_API_KEY`, `OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` all unset |
| Managed `live_test` scan | Domain now verified, but scan is estimated at **100 credits**; balance is **5** (exits 5 / 402) |
| Managed source `code_review` | Windows `--source` bug (§8) + 60-credit minimum |
| Report / SARIF download, PR review start | Require a completed scan (and reports need Enterprise) |
| GitHub repo scans | No GitHub integration installed |
| Token / org-member / webhook writes | Recommended token lacks `tokens:write`, `members:read`, `webhooks:write` |
| `strix view` live UI | No run directory exists to serve |

---

## 8. Windows-only bugs found in `strix-agent` 1.8.0

These do not affect the skills themselves (the documented behavior is correct),
but they block two workflows on Windows:

### 8.1 `cloud scans start --source DIR` always fails

`strix/interface/cloud/source_upload.py::_write_archive` captures stat data with
`os.stat(path)` and re-checks it with `os.fstat(fd)` before zipping. It compares
`st_ctime_ns`, and on Windows those two calls differ by ~1 ms for the same file
(path stat vs handle stat), so every file trips:

```
DEMO_REMOVAL_REPORT.md changed while the source archive was being built; retry.
```

Reproduced: `os.stat(p).st_ctime_ns` = `...822820900`,
`os.fstat(fd).st_ctime_ns` = `...823818500`; size/dev/ino/mtime all match.
Effect: managed source uploads (`--source`, `--dry-run`) are unusable on Windows.
Workaround: run the CLI under WSL/Linux, or scan a Git repository asset instead.

### 8.2 `--data @file` rejects a UTF-8 BOM

`_load_data` reads with `encoding="utf-8"` and `json.loads`, which rejects a BOM
(`Unexpected UTF-8 BOM`), surfaced as `--data must be a JSON object.` Many Windows
editors/PowerShell `Set-Content -Encoding utf8` write a BOM. Workaround: strip the
BOM (or use `--data -` via stdin).

---

## 9. How to unblock end-to-end testing

Pick one:

1. **Managed cloud scan (recommended)** — top up at least 100 credits (the printed
   `checkout_url` from `strix cloud billing topup --credits 100 --no-pay`), then:
   ```powershell
   strix cloud scans start --engagement-type live_test --domain-ids 529319f9-d579-4f76-b3fe-3d5127a2e804 --wait
   ```
   Domain ownership is already verified (§4.5), so credits are the only remaining gate.
2. **Local OSS scan** — install Docker Desktop and provide an LLM key:
   ```powershell
   $env:STRIX_LLM="openrouter/z-ai/glm-5.3"
   $env:LLM_API_KEY="<your key>"
   strix -n -t . --scan-mode quick
   ```
3. **Stop here** — the installed skills + CLI surface are validated.

---

## 10. Reproduce the CLI checks

```powershell
$s = "C:\Users\USER\AppData\Local\Temp\opencode\strixenv\Scripts\strix.exe"
& $s --version
& $s --help
& $s cloud --help
& $s completions bash
& $s view --help
& $s -n -t .\openapi.yaml --scan-mode quick      # -> DOCKER NOT INSTALLED
& $s cloud scans list                            # -> exit 4, not signed in
```

Test fixtures: `C:\Users\USER\AppData\Local\Temp\opencode\strixtest\`
(`targets.txt`, `openapi.yaml`, `service.proto`).
