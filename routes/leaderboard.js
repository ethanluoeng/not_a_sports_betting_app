// Feature 4: User Leaderboard (JOIN User/Bet/Event, GROUP BY user, HAVING min bets).
const express = require('express');
const pool = require('../db');
const { toPositiveInt, dbError } = require('./validate');

const router = express.Router();

// Whitelisted sort options -> ORDER BY clause (column names can't be sent as ? parameters).
const SORTS = {
  profit: 'netProfit DESC, totalStaked DESC',
  staked: 'totalStaked DESC, netProfit DESC',
  winpct: 'winPct IS NULL, winPct DESC, netProfit DESC'
};

// GET /api/leaderboard?minBets=1&sort=profit|staked|winpct&limit=25
// SQL: SELECT u.userID, u.firstName, u.lastName,
//             COUNT(*) betsPlaced, SUM(stake) totalStaked, won, lost, pending,
//             SUM(won: stake*odds - stake | lost: -stake | pending: 0) netProfit,
//             won / (won + lost) * 100 winPct
//      FROM `User` u JOIN Bet b ON b.userID = u.userID JOIN Event e ON e.eventID = b.eventID
//      GROUP BY u.userID, u.firstName, u.lastName
//      HAVING COUNT(*) >= ?  ORDER BY <chosen sort>  LIMIT ?
router.get('/', async (req, res) => {
  const minBets = req.query.minBets === undefined || req.query.minBets === '' ? 1 : toPositiveInt(req.query.minBets);
  const limit = req.query.limit === undefined || req.query.limit === '' ? 25 : toPositiveInt(req.query.limit);
  const sort = String(req.query.sort || 'profit');

  if (!minBets) return res.status(400).json({ error: 'Minimum bets must be a positive whole number.' });
  if (!limit || limit > 100) return res.status(400).json({ error: 'Top N must be a whole number from 1 to 100.' });
  if (!SORTS[sort]) return res.status(400).json({ error: 'Sort must be one of: profit, staked, winpct.' });

  try {
    const [rows] = await pool.query(
      `SELECT u.userID, u.firstName, u.lastName,
              COUNT(*) AS betsPlaced,
              ROUND(SUM(b.stake), 2) AS totalStaked,
              SUM(CASE WHEN e.eventStatus = 'Completed' AND b.pickedSide = e.winningSide THEN 1 ELSE 0 END) AS won,
              SUM(CASE WHEN e.eventStatus = 'Completed' AND b.pickedSide <> e.winningSide THEN 1 ELSE 0 END) AS lost,
              SUM(CASE WHEN e.eventStatus <> 'Completed' THEN 1 ELSE 0 END) AS pending,
              ROUND(SUM(CASE WHEN e.eventStatus = 'Completed' AND b.pickedSide = e.winningSide
                               THEN b.stake * b.oddsAtPlacement - b.stake
                             WHEN e.eventStatus = 'Completed' THEN -b.stake
                             ELSE 0 END), 2) AS netProfit,
              ROUND(100 * SUM(CASE WHEN e.eventStatus = 'Completed' AND b.pickedSide = e.winningSide THEN 1 ELSE 0 END)
                    / NULLIF(SUM(CASE WHEN e.eventStatus = 'Completed' THEN 1 ELSE 0 END), 0), 1) AS winPct
         FROM \`User\` u
         JOIN Bet b ON b.userID = u.userID
         JOIN Event e ON e.eventID = b.eventID
        GROUP BY u.userID, u.firstName, u.lastName
       HAVING COUNT(*) >= ?
        ORDER BY ${SORTS[sort]}
        LIMIT ?`,
      [minBets, limit]
    );
    res.json({ rows });
  } catch (err) {
    dbError(res, err);
  }
});

module.exports = router;
