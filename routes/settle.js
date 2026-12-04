// Feature 3: Settle Event (mark it Completed with a winning side) and show the settlement summary.
const express = require('express');
const pool = require('../db');
const { toPositiveInt, dbError } = require('./validate');

const router = express.Router();

// Builds the settlement summary for one event: every bet with Won/Lost and payout, plus totals.
// SQL: SELECT b.ticketReference, u.firstName, u.lastName, b.pickedSide, b.stake, b.oddsAtPlacement,
//             Won/Lost, payout (stake*odds for winners, 0 for losers)
//      FROM Bet b JOIN `User` u ON u.userID = b.userID JOIN Event e ON e.eventID = b.eventID
//      WHERE b.eventID = ? ORDER BY payout DESC LIMIT 100
//      (+ a COUNT/SUM query over the same JOIN for the totals of all bets)
async function settlementSummary(eventID) {
  const [events] = await pool.query(
    'SELECT eventID, eventName, scheduledAt, eventStatus, winningSide, oddsA, oddsB FROM Event WHERE eventID = ?',
    [eventID]
  );
  if (events.length === 0) return null;

  const [bets] = await pool.query(
    `SELECT b.ticketReference, u.userID, u.firstName, u.lastName, b.pickedSide, b.stake, b.oddsAtPlacement,
            CASE WHEN b.pickedSide = e.winningSide THEN 'Won' ELSE 'Lost' END AS result,
            CASE WHEN b.pickedSide = e.winningSide THEN ROUND(b.stake * b.oddsAtPlacement, 2) ELSE 0 END AS payout
       FROM Bet b
       JOIN \`User\` u ON u.userID = b.userID
       JOIN Event e ON e.eventID = b.eventID
      WHERE b.eventID = ?
      ORDER BY payout DESC, b.ticketReference
      LIMIT 100`,
    [eventID]
  );

  const [totals] = await pool.query(
    `SELECT COUNT(*) AS totalBets,
            COALESCE(SUM(b.pickedSide = e.winningSide), 0) AS winners,
            COALESCE(SUM(b.stake), 0) AS totalStaked,
            COALESCE(ROUND(SUM(CASE WHEN b.pickedSide = e.winningSide THEN b.stake * b.oddsAtPlacement ELSE 0 END), 2), 0) AS totalPayout
       FROM Bet b
       JOIN Event e ON e.eventID = b.eventID
      WHERE b.eventID = ?`,
    [eventID]
  );

  return { event: events[0], bets, totals: totals[0] };
}

// POST /api/settle
// SQL: UPDATE Event SET eventStatus = 'Completed', winningSide = ?
//      WHERE eventID = ? AND eventStatus = 'Scheduled'
// The status check in WHERE means an event can only be settled once.
router.post('/', async (req, res) => {
  const eventID = toPositiveInt(req.body.eventID);
  const winningSide = String(req.body.winningSide ?? '').trim().toUpperCase();

  if (!eventID) return res.status(400).json({ error: 'Please choose a Scheduled event.' });
  if (winningSide !== 'A' && winningSide !== 'B') return res.status(400).json({ error: 'Winning side must be A or B.' });

  try {
    const [result] = await pool.query(
      `UPDATE Event SET eventStatus = 'Completed', winningSide = ?
        WHERE eventID = ? AND eventStatus = 'Scheduled'`,
      [winningSide, eventID]
    );

    if (result.affectedRows === 0) {
      const [rows] = await pool.query('SELECT eventStatus FROM Event WHERE eventID = ?', [eventID]);
      if (rows.length === 0) return res.status(400).json({ error: `Event ${eventID} does not exist.` });
      return res.status(400).json({ error: `Event ${eventID} is already ${rows[0].eventStatus}; only Scheduled events can be settled.` });
    }

    const summary = await settlementSummary(eventID);
    res.json({ message: `Event ${eventID} settled: side ${winningSide} wins.`, ...summary });
  } catch (err) {
    dbError(res, err);
  }
});

// GET /api/settle/:eventID/summary — the same settlement summary, for an already-settled event.
router.get('/:eventID/summary', async (req, res) => {
  const eventID = toPositiveInt(req.params.eventID);
  if (!eventID) return res.status(400).json({ error: 'Event ID must be a positive whole number.' });
  try {
    const summary = await settlementSummary(eventID);
    if (!summary) return res.status(404).json({ error: `Event ${eventID} does not exist.` });
    if (summary.event.eventStatus !== 'Completed') {
      return res.status(400).json({ error: `Event ${eventID} has not been settled yet.` });
    }
    res.json(summary);
  } catch (err) {
    dbError(res, err);
  }
});

module.exports = router;
