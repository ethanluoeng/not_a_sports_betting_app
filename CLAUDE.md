# Sports Betting Tracker Web App (AISE 3309 Assignment 4)

## Project
Web interface for my MySQL database `sports_betting_tracker`. Stack: Node.js + Express + mysql2/promise + dotenv. The frontend is plain HTML/CSS/vanilla JS in /public, served by Express. The dev machine is Windows.

## Commands
- Install: `npm install`. Run: `npm start` (http://localhost:3000)
- Schema: lines 1–88 of sports_betting_tracker_load.sql. Never read the rest of that file (30k lines of INSERT data) and never modify it.

## Schema facts
- Tables (exact case): Sport, Player, Team, Roster, Event, Participant, User, UserPhone, Bet. Always backtick `User`.
- Bet.ticketReference: VARCHAR PK formatted 'TKT-' + 8 digits. The next one is MAX+1, generated inside a transaction.
- Event.eventStatus: 'Scheduled' | 'Completed'. winningSide: 'A' | 'B', NULL while Scheduled. oddsA/oddsB are decimal odds.
- Participant.participantA/B = Team.teamID if participantType='Team', Player.playerID if 'Player'.
- User.userID is AUTO_INCREMENT. A user can have many UserPhone rows.

## Scope: exactly these 5 features, one tab each
1. Register User + phone (INSERT, transaction), with a user lookup to verify it
2. Place Bet on a Scheduled event, odds set by the server (INSERT), then show the user's bet history
3. Settle Event (UPDATE to Completed + winningSide), then show the settlement summary
4. User Leaderboard (JOIN User/Bet/Event + GROUP BY/HAVING, with filters)
5. Event Betting Market (LEFT JOIN Event/Bet + GROUP BY, with filters)
Do not add features beyond these.

## Rules
- Credentials come only from .env via process.env. Never read, print, edit, or commit .env. .env.example holds placeholder values only.
- Parameterized queries (?) only. Use transactions for multi-statement writes.
- Validate on client and server. Bad input → 400 JSON with a clear message. DB errors → 500 JSON. The UI shows red error / green success banners.
- Result lists use LIMIT 100 or less.
- Keep code simple and readable: server.js, db.js, one routes/ file per feature, public/index.html, style.css, app.js. Put a short comment above each route explaining its SQL. No extra frameworks or build tools.
- Never DROP/TRUNCATE tables or delete existing data.
- Definition of done: after any code change, restart the server and have the qa-tester subagent verify the affected features. Don't report success until it returns VERDICT: ALL PASS.

## AI log (needed for my reflection slide)
At the end of every task, append an entry to AI_LOG.md (max 10 lines): date, my prompt (verbatim; the first 300 chars if long), what you changed, bugs found and how you fixed them, and how you verified the result.
