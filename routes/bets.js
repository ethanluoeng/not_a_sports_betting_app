// Feature 2: Place Bet on a Scheduled event, then show the user's bet history.
const express = require('express');
const pool = require('../db');
const { toPositiveInt, likePattern, dbError } = require('./validate');

const router = express.Router();

// GET /api/bets/events?search=text
// Scheduled events for the searchable dropdown (also used by the Settle tab).
// SQL: SELECT eventID, eventName, scheduledAt, oddsA, oddsB FROM Event
//      WHERE eventStatus = 'Scheduled' AND eventName LIKE ? ORDER BY scheduledAt, eventID LIMIT 100
router.get('/events', async (req, res) => {
  const search = String(req.query.search ?? '').trim();
  if (search.length > 150) return res.status(400).json({ error: 'Search text is too long (max 150 characters).' });
  try {
    const [rows] = await pool.query(
      `SELECT eventID, eventName, scheduledAt, oddsA, oddsB
         FROM Event
        WHERE eventStatus = 'Scheduled' AND eventName LIKE ?
        ORDER BY scheduledAt, eventID
        LIMIT 100`,
      [likePattern(search)]
    );
    res.json({ events: rows });
  } catch (err) {
    dbError(res, err);
  }
});

// POST /api/bets
// SQL (one transaction):
//   SELECT userID FROM `User` WHERE userID = ?
//   SELECT eventStatus, oddsA, oddsB FROM Event WHERE eventID = ? FOR UPDATE
//   SELECT MAX(CAST(SUBSTRING(ticketReference, 5) AS UNSIGNED)) FROM Bet
//          WHERE ticketReference LIKE 'TKT-%' FOR UPDATE           -> next ticket = MAX + 1
//   INSERT INTO Bet (ticketReference, placedAt, stake, oddsAtPlacement, eventID, pickedSide, userID)
//          VALUES (?, CURDATE(), ?, ?, ?, ?, ?)
// oddsAtPlacement is taken from the event (oddsA or oddsB), never from the client.
router.post('/', async (req, res) => {
  const userID = toPositiveInt(req.body.userID);
  const eventID = toPositiveInt(req.body.eventID);
  const pickedSide = String(req.body.pickedSide ?? '').trim().toUpperCase();
  const stakeText = String(req.body.stake ?? '').trim();
  const stake = Number(stakeText);

  if (!userID) return res.status(400).json({ error: 'User ID must be a positive whole number.' });
  if (!eventID) return res.status(400).json({ error: 'Please choose a Scheduled event.' });
  if (pickedSide !== 'A' && pickedSide !== 'B') return res.status(400).json({ error: 'Picked side must be A or B.' });
  if (!/^\d+(\.\d{1,2})?$/.test(stakeText) || !(stake > 0)) {
    return res.status(400).json({ error: 'Stake must be a number greater than 0 with at most 2 decimal places.' });
  }
  if (stake > 99999999.99) return res.status(400).json({ error: 'Stake is too large (max 99,999,999.99).' });

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();

    const [users] = await conn.query('SELECT userID FROM `User` WHERE userID = ?', [userID]);
    if (users.length === 0) {
      await conn.rollback();
      return res.status(400).json({ error: `User ${userID} does not exist.` });
    }

    const [events] = await conn.query(
      'SELECT eventName, eventStatus, oddsA, oddsB FROM Event WHERE eventID = ? FOR UPDATE',
      [eventID]
    );
    if (events.length === 0) {
      await conn.rollback();
      return res.status(400).json({ error: `Event ${eventID} does not exist.` });
    }
    const event = events[0];
    if (event.eventStatus !== 'Scheduled') {
      await conn.rollback();
      return res.status(400).json({ error: `Event ${eventID} is ${event.eventStatus}; bets can only be placed on Scheduled events.` });
    }
    const odds = pickedSide === 'A' ? event.oddsA : event.oddsB;
    if (odds == null) {
      await conn.rollback();
      return res.status(400).json({ error: `Event ${eventID} has no odds set for side ${pickedSide}.` });
    }

    const [maxRows] = await conn.query(
      `SELECT MAX(CAST(SUBSTRING(ticketReference, 5) AS UNSIGNED)) AS maxNum
         FROM Bet WHERE ticketReference LIKE 'TKT-%' FOR UPDATE`
    );
    const nextNum = Number(maxRows[0].maxNum || 0) + 1;
    const ticketReference = 'TKT-' + String(nextNum).padStart(8, '0');

    await conn.query(
      `INSERT INTO Bet (ticketReference, placedAt, stake, oddsAtPlacement, eventID, pickedSide, userID)
       VALUES (?, CURDATE(), ?, ?, ?, ?, ?)`,
      [ticketReference, stake, odds, eventID, pickedSide, userID]
    );
    await conn.commit();

    res.status(201).json({
      message: `Bet ${ticketReference} placed: $${stake.toFixed(2)} on side ${pickedSide} of "${event.eventName}" at odds ${odds}.`,
      ticketReference, userID, eventID, pickedSide, stake, oddsAtPlacement: odds
    });
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    dbError(res, err);
  } finally {
    if (conn) conn.release();
  }
});

// GET /api/bets/user/:id
// Bet history for one user (most recent first).
// SQL: SELECT b.*, e.eventName, e.eventStatus, e.winningSide, result, payout
//      FROM Bet b JOIN Event e ON e.eventID = b.eventID
//      WHERE b.userID = ? ORDER BY b.placedAt DESC, b.ticketReference DESC LIMIT 100
router.get('/user/:id', async (req, res) => {
  const userID = toPositiveInt(req.params.id);
  if (!userID) return res.status(400).json({ error: 'User ID must be a positive whole number.' });
  try {
    const [users] = await pool.query('SELECT firstName, lastName FROM `User` WHERE userID = ?', [userID]);
    if (users.length === 0) return res.status(404).json({ error: `No user found with userID ${userID}.` });
    const [rows] = await pool.query(
      `SELECT b.ticketReference, b.placedAt, e.eventName, e.scheduledAt, b.pickedSide,
              b.stake, b.oddsAtPlacement, e.eventStatus, e.winningSide,
              CASE WHEN e.eventStatus <> 'Completed' THEN 'Pending'
                   WHEN b.pickedSide = e.winningSide THEN 'Won' ELSE 'Lost' END AS result,
              CASE WHEN e.eventStatus = 'Completed' AND b.pickedSide = e.winningSide
                   THEN ROUND(b.stake * b.oddsAtPlacement, 2)
                   WHEN e.eventStatus = 'Completed' THEN 0 ELSE NULL END AS payout
         FROM Bet b
         JOIN Event e ON e.eventID = b.eventID
        WHERE b.userID = ?
        ORDER BY b.placedAt DESC, b.ticketReference DESC
        LIMIT 100`,
      [userID]
    );
    res.json({ user: { userID, ...users[0] }, bets: rows });
  } catch (err) {
    dbError(res, err);
  }
});

module.exports = router;
