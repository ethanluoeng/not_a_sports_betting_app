# AI Development Log

Tool: Claude Code (VS Code extension), with a custom qa-tester subagent

## 2026-12-03 — Build the full web app
- Prompt: "Act as a senior full-stack developer. Build a complete web app in this folder for my MySQL database `sports_betting_tracker` (a sports betting tracker). Stack: Node.js + Express + mysql2 (promise pool) + dotenv, with a plain HTML/CSS/vanilla JS frontend served by Express from /public. I'm on Windows. Schema: read the CREATE TA…"
- Changed: created server.js, db.js, routes/{users,bets,settle,leaderboard,market,validate}.js, public/{index.html,style.css,app.js}, package.json, .env.example, README.md; added node_modules/ to .gitignore.
- Bug: DB connection errors (AggregateError) produced an empty "Database error: " message. Fixed dbError() to report the error code with a hint.
- Design choice (not an observed bug): used pool.query instead of execute because mysql2 prepared statements are known to reject `LIMIT ?`. LIMIT stays parameterized.
- Verified: restarted the server; 22 curl checks of invalid input returned the correct 400/404 JSON, and the page served 200.
- BLOCKED: MySQL isn't running on localhost:3306 (ECONNREFUSED; no MySQL service/install/container found), so the valid-input DB tests haven't run yet.

## 2026-12-03 — Check whether MySQL is running
- Prompt: "check if the mysql server runs now"
- Changed: nothing in the code.
- Found: Windows service MySQL80 is Running (Automatic) and port 3306 accepts connections. A mysql2 test login with the app's settings failed: PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED (caching_sha2_password over a non-TLS connection). A TLS retry was blocked by a permission check; left for the user to decide.
- Verified: Get-Service, Test-NetConnection, and a one-off node connection test.

## 2026-12-03 — Retry the DB connection after a password fix
- Prompt: "try again, i think the password was wrong"
- Changed: nothing in the code (the user corrected the password in .env).
- Found: the earlier PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED error came from the bad password, not from the connection setup; no db.js change was needed.
- Verified: a one-off mysql2 connection with the app's settings returned MySQL 8.0.46, database sports_betting_tracker, 10000 Bet rows.

## 2026-12-03 — Run every endpoint test against the live database
- Prompt: "run all the tests, test rows are fine"
- Changed: nothing in the code. Test data written: userID 1001 "Test User-AI" + 1 phone; bets TKT-00010001..03 on event 1240; event 1240 settled as Completed, side A.
- Bugs found: none. Every valid request returned 200/201 with correct numbers (payouts, totals and ticket MAX+1 checked by hand); every invalid one returned a clear 400/404.
- Verified: started the server and ran 43 curl checks across all 5 features (valid + invalid input, malformed JSON, client-sent odds ignored, double-settle refused, LIMIT 100 caps, LIKE/SQL-style search text matched literally).

## 2026-12-03 — QA round 1 (autonomous QA + packaging workflow)
- Prompt: "Run the QA and packaging workflow autonomously without stopping to ask me: A) Make sure the server is running on port 3000 (restart it with npm start if needed). B) Use the qa-tester subagent to test all 5 features. Fix every FAIL it reports, restart the server, then run qa-tester again. Repeat until it returns VERDICT: ALL PASS, up to 4 rounds..."
- Issues found: none. 50 checks across all 5 features plus the UI wiring passed. Notes, not failures: betting with an unknown userID returns 400 (not 404); GET /api/settle/:id/summary isn't used by the UI; the 0-bet LEFT JOIN case was checked by code review only.
- Fix: none needed. The server was already running on :3000 (HTTP 200), so no restart.
- Test rows: userID 1002 "QA Test" (phone 519-555-0199); bets TKT-00010004 (A, 10.00 @ 2.557) and TKT-00010005 (B, 5.50 @ 1.518) on event 1353; event 1353 settled Completed, side A.
- Result: VERDICT: ALL PASS on round 1. No further rounds were needed.

## 2026-12-03 — Package for submission
- Prompt: same as above (steps D–E).
- Changed: added sports_betting_tracker_dump.sql (mysqldump --single-transaction --routines --triggers; credentials from .env via MYSQL_PWD, never printed) and A04_submission.zip (made with Windows tar.exe).
- Bug found: my first dump check reported 0 tables because MySQL on Windows (lower_case_table_names=1) writes table names in lowercase (`bet`, `user`, ...). Fixed by matching lowercase names.
- Verified: the dump has CREATE TABLE + INSERT for all 9 tables. The DB has 0 views (information_schema.VIEWS), so there were none to include. Listed the zip contents to check that .env, node_modules and the load SQL are excluded.

## 2026-12-03 — Settle tab: show summary + "View settlement by event ID" (QA round 2)
- Prompt: "The settlement summary route (GET /api/settle/:id/summary) isn't called by the page. In the Settle Event tab: 1) after a successful settle, render the summary table if it isn't already shown; 2) add a small "View settlement by event ID" box that calls the summary route, so any Completed event's results can be checked..."
- Changed: index.html adds the #summary-form inline card. app.js adds its handler (GET summary → renderSettlement, red banner on error); after a settle, it falls back to the GET route if the POST response has no summary and pre-fills the box with the event ID. Restarted the server, then re-dumped the DB and rebuilt the zip.
- Bugs found: none. Notes: the 1240 total payout is 0.01 below the sum of the per-row payouts (rounding per row vs. on the total); POST for a nonexistent event returns 400, not 404.
- Test rows: bet TKT-00010006 (user 1002, event 2389, B, 4.00 @ 2.211); event 2389 settled Completed, side B.
- Verified: qa-tester re-checked only Feature 3 (19 checks: summary route 200/400/404, settle end-to-end, POST response = GET summary, double-settle refused, UI wiring). VERDICT: ALL PASS.

## 2026-12-03 — Commit and push
- Prompt: "commit and push everything"
- Changed: first commit d691f5b on main (23 files: source, docs, .claude agent/settings, dump, load SQL, submission zip), pushed to origin (GitHub), main tracks origin/main.
- Bugs found: none. Checked first that .env and node_modules are gitignored and that no secret files were staged.
- Verified: git push output shows "[new branch] main -> main"; the remote was empty beforehand.
