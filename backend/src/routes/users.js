// src/routes/users.js
const express = require('express');
const router = express.Router();
const crypto = require('crypto');

function getPool(req) { return req.app.get('db'); }

function hashPassword(password) {
  return crypto.createHash('sha256').update(password).digest('hex');
}

// POST /api/users/login
router.post('/login', async (req, res) => {
  const pool = getPool(req);
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });
  try {
    const result = await pool.query('SELECT * FROM users WHERE username = $1', [username]);
    if (result.rowCount === 0) return res.status(401).json({ error: 'Invalid credentials' });
    const user = result.rows[0];
    if (!user.is_active) return res.status(403).json({ error: 'Account disabled' });
    if (user.password_hash !== hashPassword(password)) return res.status(401).json({ error: 'Invalid credentials' });
    await pool.query('UPDATE users SET last_login = NOW() WHERE id = $1', [user.id]);
    res.json({ success: true, user: { id: user.id, username: user.username, role: user.role, email: user.email } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/users — list all users (no password hashes)
router.get('/', async (req, res) => {
  const pool = getPool(req);
  try {
    const result = await pool.query(
      'SELECT id, username, email, role, is_active, last_login, created_at FROM users ORDER BY created_at DESC'
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// POST /api/users — create user
router.post('/', async (req, res) => {
  const pool = getPool(req);
  const { username, email, password, role, is_active } = req.body;
  if (!username || !password || !role) return res.status(400).json({ error: 'Username, password and role are required' });
  try {
    const pwdHash = hashPassword(password);
    const result = await pool.query(
      `INSERT INTO users (username, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, username, email, role, is_active, created_at`,
      [username, email || null, pwdHash, role, is_active !== false]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(400).json({ error: 'Username already exists' });
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// PUT /api/users/:id — update user
router.put('/:id', async (req, res) => {
  const pool = getPool(req);
  const { id } = req.params;
  const { username, email, password, role, is_active } = req.body;
  try {
    let pwdHash = null;
    if (password) pwdHash = hashPassword(password);

    const result = await pool.query(
      `UPDATE users SET
        username   = COALESCE($1, username),
        email      = COALESCE($2, email),
        password_hash = COALESCE($3, password_hash),
        role       = COALESCE($4, role),
        is_active  = COALESCE($5, is_active)
       WHERE id = $6
       RETURNING id, username, email, role, is_active, last_login, created_at`,
      [username || null, email || null, pwdHash, role || null, is_active !== undefined ? is_active : null, id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'User not found' });
    res.json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(400).json({ error: 'Username already exists' });
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// DELETE /api/users/:id
router.delete('/:id', async (req, res) => {
  const pool = getPool(req);
  const { id } = req.params;
  try {
    const result = await pool.query('DELETE FROM users WHERE id = $1 RETURNING id, username', [id]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'User not found' });
    res.json({ success: true, deleted: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;
