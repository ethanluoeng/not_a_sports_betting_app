# Sports Betting Tracker: Web App

A single-page web interface for the MySQL database `sports_betting_tracker`.
Stack: Node.js, Express, mysql2 (promise pool) and dotenv on the server, with plain HTML/CSS/vanilla JS in `/public`.

## Setup

1. Install Node.js 18+ and MySQL 8.
2. Load the database (this **drops and recreates** `sports_betting_tracker`):
   ```
   mysql -u <user> -p < sports_betting_tracker_load.sql
   ```
3. Copy `.env.example` to `.env` and fill in your own values:
   ```
   DB_HOST=localhost
   DB_PORT=3306
   DB_USER=your_mysql_user
   DB_PASSWORD=your_mysql_password
   DB_NAME=sports_betting_tracker
   PORT=3000
   ```
4. Install dependencies: `npm install`

## Run

```
npm start
```
Open **http://localhost:3000**.

## Project structure

```
server.js            Express app: static files + API routes + JSON error handling
db.js                mysql2 promise pool (reads .env)
routes/users.js      Feature 1: Register User / look up user
routes/bets.js       Feature 2: Place Bet / bet history / Scheduled-event search
routes/settle.js     Feature 3: Settle Event / settlement summary
routes/leaderboard.js Feature 4: User Leaderboard
routes/market.js     Feature 5: Event Betting Market
routes/validate.js   shared validation and error helpers
public/              index.html, style.css, app.js
```

All queries use `?` placeholders. Inputs are validated in the browser and again on the server: bad input returns HTTP 400 with a JSON `error` message, and database failures return HTTP 500. Result lists are capped at 100 rows.

## Features and their SQL

### 1. Register User (INSERT, transaction)
`POST /api/users` with `{ firstName, lastName, phone }`
```sql
START TRANSACTION;
INSERT INTO `User` (firstName, lastName) VALUES (?, ?);
INSERT INTO UserPhone (phoneNumber, userID) VALUES (?, <insertId>);
COMMIT;   -- ROLLBACK on any error
```
`GET /api/users/:id` is the lookup box used to verify the insert:
```sql
SELECT userID, firstName, lastName FROM `User` WHERE userID = ?;
SELECT phoneNumber FROM UserPhone WHERE userID = ? ORDER BY phoneNumber;
```

### 2. Place Bet (INSERT, transaction)
`GET /api/bets/events?search=` fills the searchable event dropdown (also used by Settle Event):
```sql
SELECT eventID, eventName, scheduledAt, oddsA, oddsB FROM Event
WHERE eventStatus = 'Scheduled' AND eventName LIKE ?
ORDER BY scheduledAt, eventID LIMIT 100;
```
`POST /api/bets` with `{ userID, eventID, pickedSide, stake }`. The server picks the odds; the client never sends them.
```sql
START TRANSACTION;
SELECT userID FROM `User` WHERE userID = ?;                                  -- 400 if missing
SELECT eventName, eventStatus, oddsA, oddsB FROM Event WHERE eventID = ? FOR UPDATE; -- 400 if not Scheduled
SELECT MAX(CAST(SUBSTRING(ticketReference, 5) AS UNSIGNED)) AS maxNum
  FROM Bet WHERE ticketReference LIKE 'TKT-%' FOR UPDATE;                   -- next = 'TKT-' + LPAD(max+1, 8)
INSERT INTO Bet (ticketReference, placedAt, stake, oddsAtPlacement, eventID, pickedSide, userID)
VALUES (?, CURDATE(), ?, ?, ?, ?, ?);
COMMIT;
```
`GET /api/bets/user/:id` shows the bet history afterwards, with the new ticket highlighted:
```sql
SELECT b.ticketReference, b.placedAt, e.eventName, e.scheduledAt, b.pickedSide, b.stake,
       b.oddsAtPlacement, e.eventStatus, e.winningSide,
       CASE WHEN e.eventStatus <> 'Completed' THEN 'Pending'
            WHEN b.pickedSide = e.winningSide THEN 'Won' ELSE 'Lost' END AS result,
       CASE WHEN e.eventStatus = 'Completed' AND b.pickedSide = e.winningSide
            THEN ROUND(b.stake * b.oddsAtPlacement, 2)
            WHEN e.eventStatus = 'Completed' THEN 0 END AS payout
FROM Bet b JOIN Event e ON e.eventID = b.eventID
WHERE b.userID = ?
ORDER BY b.placedAt DESC, b.ticketReference DESC LIMIT 100;
```

### 3. Settle Event (UPDATE)
`POST /api/settle` with `{ eventID, winningSide }`
```sql
UPDATE Event SET eventStatus = 'Completed', winningSide = ?
WHERE eventID = ? AND eventStatus = 'Scheduled';   -- 0 rows affected => 400 (missing or already settled)
```
Then the settlement summary (also available at `GET /api/settle/:eventID/summary`):
```sql
SELECT b.ticketReference, u.userID, u.firstName, u.lastName, b.pickedSide, b.stake, b.oddsAtPlacement,
       CASE WHEN b.pickedSide = e.winningSide THEN 'Won' ELSE 'Lost' END AS result,
       CASE WHEN b.pickedSide = e.winningSide THEN ROUND(b.stake * b.oddsAtPlacement, 2) ELSE 0 END AS payout
FROM Bet b JOIN `User` u ON u.userID = b.userID JOIN Event e ON e.eventID = b.eventID
WHERE b.eventID = ?
ORDER BY payout DESC, b.ticketReference LIMIT 100;

SELECT COUNT(*) AS totalBets,
       COALESCE(SUM(b.pickedSide = e.winningSide), 0) AS winners,
       COALESCE(SUM(b.stake), 0) AS totalStaked,
       COALESCE(ROUND(SUM(CASE WHEN b.pickedSide = e.winningSide
                               THEN b.stake * b.oddsAtPlacement ELSE 0 END), 2), 0) AS totalPayout
FROM Bet b JOIN Event e ON e.eventID = b.eventID
WHERE b.eventID = ?;
```

### 4. User Leaderboard (JOIN + GROUP BY + HAVING)
`GET /api/leaderboard?minBets=1&sort=profit|staked|winpct&limit=25`
```sql
SELECT u.userID, u.firstName, u.lastName,
       COUNT(*) AS betsPlaced,
       ROUND(SUM(b.stake), 2) AS totalStaked,
       SUM(CASE WHEN e.eventStatus = 'Completed' AND b.pickedSide =  e.winningSide THEN 1 ELSE 0 END) AS won,
       SUM(CASE WHEN e.eventStatus = 'Completed' AND b.pickedSide <> e.winningSide THEN 1 ELSE 0 END) AS lost,
       SUM(CASE WHEN e.eventStatus <> 'Completed' THEN 1 ELSE 0 END) AS pending,
       ROUND(SUM(CASE WHEN e.eventStatus = 'Completed' AND b.pickedSide = e.winningSide
                        THEN b.stake * b.oddsAtPlacement - b.stake
                      WHEN e.eventStatus = 'Completed' THEN -b.stake
                      ELSE 0 END), 2) AS netProfit,
       ROUND(100 * SUM(CASE WHEN e.eventStatus = 'Completed' AND b.pickedSide = e.winningSide THEN 1 ELSE 0 END)
             / NULLIF(SUM(CASE WHEN e.eventStatus = 'Completed' THEN 1 ELSE 0 END), 0), 1) AS winPct
FROM `User` u
JOIN Bet b   ON b.userID = u.userID
JOIN Event e ON e.eventID = b.eventID
GROUP BY u.userID, u.firstName, u.lastName
HAVING COUNT(*) >= ?
ORDER BY netProfit DESC, totalStaked DESC   -- or totalStaked / winPct (chosen from a fixed whitelist)
LIMIT ?;
```

### 5. Event Betting Market (LEFT JOIN + GROUP BY)
`GET /api/market?status=All|Scheduled|Completed&search=text`
```sql
SELECT e.eventID, e.eventName, e.scheduledAt, e.eventStatus, e.winningSide, e.oddsA, e.oddsB,
       COUNT(b.ticketReference) AS totalBets,
       COALESCE(SUM(b.pickedSide = 'A'), 0) AS betsOnA,
       COALESCE(SUM(b.pickedSide = 'B'), 0) AS betsOnB,
       COALESCE(ROUND(SUM(b.stake), 2), 0) AS totalStaked,
       COALESCE(ROUND(SUM(CASE WHEN b.pickedSide = 'A' THEN b.stake * b.oddsAtPlacement ELSE 0 END), 2), 0) AS payoutIfA,
       COALESCE(ROUND(SUM(CASE WHEN b.pickedSide = 'B' THEN b.stake * b.oddsAtPlacement ELSE 0 END), 2), 0) AS payoutIfB
FROM Event e
LEFT JOIN Bet b ON b.eventID = e.eventID          -- events with zero bets are kept
WHERE (? = 'All' OR e.eventStatus = ?) AND e.eventName LIKE ?
GROUP BY e.eventID, e.eventName, e.scheduledAt, e.eventStatus, e.winningSide, e.oddsA, e.oddsB
ORDER BY e.scheduledAt DESC, e.eventID DESC
LIMIT 100;
```
