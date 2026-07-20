// src/routes/events.js
const express = require('express');
const router = express.Router();

function getPool(req) {
  return req.app.get('db');
}

// GET events for a gateway (filterable by type, severity, date range)
router.get('/:gatewayId/events', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId } = req.params;
  const { type, severity, from, to, limit = 500 } = req.query;

  let query = 'SELECT * FROM events WHERE gateway_id = $1 AND acknowledged = false';
  const params = [gatewayId];

  if (type) {
    params.push(type);
    query += ` AND event_type = $${params.length}`;
  }
  if (severity) {
    params.push(severity);
    query += ` AND severity = $${params.length}`;
  }
  if (from) {
    params.push(new Date(from));
    query += ` AND timestamp >= $${params.length}`;
  }
  if (to) {
    params.push(new Date(to));
    query += ` AND timestamp <= $${params.length}`;
  }

  query += ` ORDER BY timestamp DESC LIMIT $${params.length + 1}`;
  params.push(Number(limit));

  try {
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET distinct event types for a gateway (for dynamic filter dropdown)
router.get('/:gatewayId/events/types', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId } = req.params;
  try {
    const result = await pool.query(
      `SELECT DISTINCT event_type FROM events WHERE gateway_id = $1 AND acknowledged = false ORDER BY event_type`,
      [gatewayId]
    );
    res.json(result.rows.map(r => r.event_type));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// POST create event log
router.post('/:gatewayId/events', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId } = req.params;
  const { event_type, severity, source, message, details } = req.body;

  if (!event_type || !message) {
    return res.status(400).json({ error: 'event_type and message are required' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO events (gateway_id, event_type, severity, source, message, details)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [gatewayId, event_type, severity || 'info', source || 'system', message, details ? JSON.stringify(details) : null]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// POST acknowledge event log
router.post('/:gatewayId/events/:eventId/ack', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId, eventId } = req.params;
  try {
    const result = await pool.query(
      'UPDATE events SET acknowledged = true WHERE id = $1 AND gateway_id = $2 RETURNING *',
      [eventId, gatewayId]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Event not found' });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// POST acknowledge all event logs for a gateway
router.post('/:gatewayId/events/ack-all', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId } = req.params;
  try {
    const result = await pool.query(
      'UPDATE events SET acknowledged = true WHERE gateway_id = $1 AND acknowledged = false RETURNING *',
      [gatewayId]
    );
    res.json({ acknowledgedCount: result.rowCount });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;


