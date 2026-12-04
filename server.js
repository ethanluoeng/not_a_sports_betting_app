// Express entry point: serves the frontend from /public and the JSON API under /api.
require('dotenv').config();
const path = require('path');
const express = require('express');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api/users', require('./routes/users'));
app.use('/api/bets', require('./routes/bets'));
app.use('/api/settle', require('./routes/settle'));
app.use('/api/leaderboard', require('./routes/leaderboard'));
app.use('/api/market', require('./routes/market'));

// Unknown API routes -> JSON 404.
app.use('/api', (req, res) => res.status(404).json({ error: 'Unknown API endpoint.' }));

// Malformed JSON bodies -> 400; anything else unexpected -> 500.
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON.' });
  console.error(err);
  res.status(500).json({ error: 'Internal server error.' });
});

const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, () => console.log(`Sports Betting Tracker running at http://localhost:${PORT}`));
