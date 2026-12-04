// Feature 5: Event Betting Market (Event LEFT JOIN Bet, GROUP BY event).
const express = require('express');
const pool = require('../db');
const { likePattern, dbError } = require('./validate');

const router = express.Router();

const STATUSES = ['All', 'Scheduled', 'Completed'];

// GET /api/market?status=All|Scheduled|Completed&search=text
// SQL: SELECT e.eventID, e.eventName, e.scheduledAt, e.eventStatus, e.winningSide,
//             COUNT(b.ticketReference) totalBets, bets on A, bets on B, SUM(stake) totalStaked,
//             SUM(stake*odds for A bets) payoutIfA, SUM(stake*odds for B bets) payoutIfB
//      FROM Event e LEFT JOIN Bet b ON b.eventID = e.eventID      -- keeps events with 0 bets
//      WHERE (? = 'All' OR e.eventStatus = ?) AND e.eventName LIKE ?
//      GROUP BY e.eventID ORDER BY e.scheduledAt DESC, e.eventID DESC LIMIT 100
router.get('/', async (req, res) => {
  const status = String(req.query.status || 'All');
  const search = String(req.query.search ?? '').trim();

  if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Status must be All, Scheduled or Completed.' });
  if (search.length > 150) return res.status(400).json({ error: 'Search text is too long (max 150 characters).' });

  try {
    const [rows] = await pool.query(
      `SELECT e.eventID, e.eventName, e.scheduledAt, e.eventStatus, e.winningSide, e.oddsA, e.oddsB,
              COUNT(b.ticketReference) AS totalBets,
              COALESCE(SUM(b.pickedSide = 'A'), 0) AS betsOnA,
              COALESCE(SUM(b.pickedSide = 'B'), 0) AS betsOnB,
              COALESCE(ROUND(SUM(b.stake), 2), 0) AS totalStaked,
              COALESCE(ROUND(SUM(CASE WHEN b.pickedSide = 'A' THEN b.stake * b.oddsAtPlacement ELSE 0 END), 2), 0) AS payoutIfA,
              COALESCE(ROUND(SUM(CASE WHEN b.pickedSide = 'B' THEN b.stake * b.oddsAtPlacement ELSE 0 END), 2), 0) AS payoutIfB
         FROM Event e
         LEFT JOIN Bet b ON b.eventID = e.eventID
        WHERE (? = 'All' OR e.eventStatus = ?)
          AND e.eventName LIKE ?
        GROUP BY e.eventID, e.eventName, e.scheduledAt, e.eventStatus, e.winningSide, e.oddsA, e.oddsB
        ORDER BY e.scheduledAt DESC, e.eventID DESC
        LIMIT 100`,
      [status, status, likePattern(search)]
    );
    res.json({ rows });
  } catch (err) {
    dbError(res, err);
  }
});

module.exports = router;
