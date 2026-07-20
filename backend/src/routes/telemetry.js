// src/routes/telemetry.js

const express = require('express');
const router = express.Router();

function getPool(req) { return req.app.get('db'); }

// GET telemetry data with optional filters
// Query params: gatewayId, tagId, from (ISO), to (ISO)
router.get('/', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId, tagId, from, to } = req.query;
  const conditions = [];
  const values = [];
  let idx = 1;
  if (gatewayId) { conditions.push(`gateway_id = $${idx++}`); values.push(gatewayId); }
  if (tagId) { conditions.push(`tag_id = $${idx++}`); values.push(tagId); }
  if (from) { conditions.push(`timestamp >= $${idx++}`); values.push(from); }
  if (to) { conditions.push(`timestamp <= $${idx++}`); values.push(to); }
  const whereClause = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  const sql = `SELECT * FROM telemetry ${whereClause} ORDER BY timestamp DESC LIMIT 5000`;
  try {
    const result = await pool.query(sql, values);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;
