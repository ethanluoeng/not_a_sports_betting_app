// Feature 1: Register User (+ phone) and look up a user by ID.
const express = require('express');
const pool = require('../db');
const { toPositiveInt, dbError } = require('./validate');

const router = express.Router();

const NAME_RE = /^[A-Za-z][A-Za-z .'-]{0,49}$/;
const PHONE_RE = /^\+?[0-9 ()-]{7,20}$/;

// POST /api/users
// SQL (one transaction):
//   INSERT INTO `User` (firstName, lastName) VALUES (?, ?)
//   INSERT INTO UserPhone (phoneNumber, userID) VALUES (?, <new userID>)
router.post('/', async (req, res) => {
  const firstName = String(req.body.firstName ?? '').trim();
  const lastName = String(req.body.lastName ?? '').trim();
  const phone = String(req.body.phone ?? '').trim();

  if (!firstName || !lastName || !phone) {
    return res.status(400).json({ error: 'First name, last name and phone number are all required.' });
  }
  if (!NAME_RE.test(firstName) || !NAME_RE.test(lastName)) {
    return res.status(400).json({ error: 'Names must start with a letter, use only letters, spaces, . \' or -, and be at most 50 characters.' });
  }
  const digits = phone.replace(/\D/g, '').length;
  if (!PHONE_RE.test(phone) || digits < 7 || digits > 15) {
    return res.status(400).json({ error: 'Phone number must contain 7–15 digits (allowed: digits, spaces, +, -, parentheses; max 20 characters).' });
  }

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [userResult] = await conn.query(
      'INSERT INTO `User` (firstName, lastName) VALUES (?, ?)',
      [firstName, lastName]
    );
    const userID = userResult.insertId;
    await conn.query(
      'INSERT INTO UserPhone (phoneNumber, userID) VALUES (?, ?)',
      [phone, userID]
    );
    await conn.commit();
    res.status(201).json({ message: `User registered with userID ${userID}.`, userID, firstName, lastName, phone });
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    dbError(res, err);
  } finally {
    if (conn) conn.release();
  }
});

// GET /api/users/:id
// SQL: SELECT userID, firstName, lastName FROM `User` WHERE userID = ?
//      SELECT phoneNumber FROM UserPhone WHERE userID = ?
router.get('/:id', async (req, res) => {
  const userID = toPositiveInt(req.params.id);
  if (!userID) return res.status(400).json({ error: 'User ID must be a positive whole number.' });

  try {
    const [users] = await pool.query(
      'SELECT userID, firstName, lastName FROM `User` WHERE userID = ?',
      [userID]
    );
    if (users.length === 0) return res.status(404).json({ error: `No user found with userID ${userID}.` });
    const [phones] = await pool.query(
      'SELECT phoneNumber FROM UserPhone WHERE userID = ? ORDER BY phoneNumber',
      [userID]
    );
    res.json({ user: users[0], phones: phones.map((p) => p.phoneNumber) });
  } catch (err) {
    dbError(res, err);
  }
});

module.exports = router;
