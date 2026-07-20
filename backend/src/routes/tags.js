// src/routes/tags.js
const express = require('express');
const router = express.Router();
const { syncTags } = require('./configs');

function getPool(req) { return req.app.get('db'); }

// GET all tags for a gateway (optionally filter by slaveId)
router.get('/:gatewayId/tags', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId } = req.params;
  const { slaveId } = req.query;
  const queryParams = [gatewayId];
  let sql = 'SELECT * FROM tags WHERE gateway_id = $1';
  if (slaveId) {
    queryParams.push(slaveId);
    sql += ` AND slave_id = $${queryParams.length}`;
  }
  sql += ' ORDER BY tag_id';
  try {
    const result = await pool.query(sql, queryParams);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

function getMqtt(req) { return req.app.get('mqttClient'); }
function getPushConfig(req) { return req.app.get('pushGatewayConfig'); }

// POST create a new tag
router.post('/:gatewayId/tags', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId } = req.params;
  const { slave_id, tag_id, tag_name, address, datatype, scan_rate, unit, permission, reg_count } = req.body;
  if (!slave_id || !tag_id || !tag_name || address === undefined || !datatype || !scan_rate) {
    return res.status(400).json({ error: 'Missing required tag fields' });
  }
  const validPermission = (permission && ['RO', 'WO', 'RW'].includes(permission)) ? permission : 'RW';
  const validRegCount = Number(reg_count) || 1;
  try {
    const result = await pool.query(
      `INSERT INTO tags (gateway_id, slave_id, tag_id, tag_name, address, datatype, scan_rate, unit, permission, reg_count)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
      [gatewayId, slave_id, tag_id, tag_name, address, datatype, scan_rate, unit, validPermission, validRegCount]
    );

    // Log to events table
    await pool.query(
      `INSERT INTO events (gateway_id, event_type, severity, source, message, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [gatewayId, 'config_change', 'info', 'api', `Created tag: ${tag_id} (${tag_name})`, JSON.stringify(result.rows[0])]
    );

    // Push config to gateway
    const pushConfig = getPushConfig(req);
    if (pushConfig) pushConfig(pool, getMqtt(req), gatewayId);
    syncTags(pool, getMqtt(req), gatewayId);

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// POST bulk create/upsert tags
router.post('/:gatewayId/tags/bulk', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId } = req.params;
  const tags = req.body;

  if (!Array.isArray(tags)) {
    return res.status(400).json({ error: 'Body must be an array of tags' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const inserted = [];
    for (const tag of tags) {
      const { slave_id, tag_id, tag_name, address, datatype, scan_rate, unit, permission, reg_count } = tag;
      if (slave_id === undefined || !tag_id || !tag_name || address === undefined || !datatype || scan_rate === undefined) {
        throw new Error(`Missing required fields on tag: ${JSON.stringify(tag)}`);
      }
      const validPermission = (permission && ['RO', 'WO', 'RW'].includes(permission)) ? permission : 'RW';
      const validRegCount = Number(reg_count) || 1;

      const result = await client.query(
        `INSERT INTO tags (gateway_id, slave_id, tag_id, tag_name, address, datatype, scan_rate, unit, permission, reg_count)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (gateway_id, tag_id) 
         DO UPDATE SET 
           slave_id = EXCLUDED.slave_id,
           tag_name = EXCLUDED.tag_name,
           address = EXCLUDED.address,
           datatype = EXCLUDED.datatype,
           scan_rate = EXCLUDED.scan_rate,
           unit = EXCLUDED.unit,
           permission = EXCLUDED.permission,
           reg_count = EXCLUDED.reg_count
         RETURNING *`,
        [gatewayId, slave_id, tag_id, tag_name, address, datatype, scan_rate, unit, validPermission, validRegCount]
      );
      inserted.push(result.rows[0]);
    }

    // Log to events table
    await client.query(
      `INSERT INTO events (gateway_id, event_type, severity, source, message, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [gatewayId, 'config_change', 'info', 'api', `Bulk imported/updated ${inserted.length} tags`, JSON.stringify({ count: inserted.length })]
    );

    await client.query('COMMIT');

    // Push updated config to MQTT
    const pushConfig = getPushConfig(req);
    if (pushConfig) pushConfig(pool, getMqtt(req), gatewayId);
    syncTags(pool, getMqtt(req), gatewayId);

    res.status(201).json({ success: true, count: inserted.length, tags: inserted });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Bulk tag insert failed:', err);
    res.status(400).json({ error: err.message || 'Bulk tag insert failed' });
  } finally {
    client.release();
  }
});

// PUT update an existing tag (partial update allowed)
router.put('/:gatewayId/tags/:tagId', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId, tagId } = req.params;
  const { slave_id, tag_name, address, datatype, scan_rate, unit, permission, reg_count } = req.body;
  // Build dynamic SET clause
  const fields = [];
  const values = [gatewayId, tagId];
  let idx = 3;
  if (slave_id !== undefined) { fields.push(`slave_id = $${idx++}`); values.push(slave_id); }
  if (tag_name !== undefined) { fields.push(`tag_name = $${idx++}`); values.push(tag_name); }
  if (address !== undefined) { fields.push(`address = $${idx++}`); values.push(address); }
  if (datatype !== undefined) { fields.push(`datatype = $${idx++}`); values.push(datatype); }
  if (scan_rate !== undefined) { fields.push(`scan_rate = $${idx++}`); values.push(scan_rate); }
  if (unit !== undefined) { fields.push(`unit = $${idx++}`); values.push(unit); }
  if (reg_count !== undefined) { fields.push(`reg_count = $${idx++}`); values.push(Number(reg_count) || 1); }
  if (permission !== undefined) {
    if (['RO', 'WO', 'RW'].includes(permission)) {
      fields.push(`permission = $${idx++}`);
      values.push(permission);
    } else {
      return res.status(400).json({ error: 'Invalid permission value. Must be RO, WO, or RW.' });
    }
  }
  if (fields.length === 0) return res.status(400).json({ error: 'No fields to update' });
  const setClause = fields.join(', ');
  const sql = `UPDATE tags SET ${setClause} WHERE gateway_id = $1 AND tag_id = $2 RETURNING *`;
  try {
    const result = await pool.query(sql, values);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Tag not found' });

    await pool.query(
      `INSERT INTO events (gateway_id, event_type, severity, source, message, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [gatewayId, 'config_change', 'info', 'api', `Updated tag configuration: ${tagId}`, JSON.stringify(result.rows[0])]
    );

    // Push config to gateway
    const pushConfig = getPushConfig(req);
    if (pushConfig) pushConfig(pool, getMqtt(req), gatewayId);
    syncTags(pool, getMqtt(req), gatewayId);

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// DELETE a tag
router.delete('/:gatewayId/tags/:tagId', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId, tagId } = req.params;
  try {
    const result = await pool.query(
      'DELETE FROM tags WHERE gateway_id = $1 AND tag_id = $2 RETURNING *',
      [gatewayId, tagId]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Tag not found' });

    await pool.query(
      `INSERT INTO events (gateway_id, event_type, severity, source, message, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [gatewayId, 'config_change', 'warning', 'api', `Deleted tag: ${tagId}`, JSON.stringify(result.rows[0])]
    );

    // Push config to gateway
    const pushConfig = getPushConfig(req);
    if (pushConfig) pushConfig(pool, getMqtt(req), gatewayId);
    syncTags(pool, getMqtt(req), gatewayId);

    res.json({ deleted: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// POST /api/gateways/:gatewayId/tags/:tagId/write — write a value to a tag
router.post('/:gatewayId/tags/:tagId/write', async (req, res) => {
  const pool = getPool(req);
  const mqttClient = getMqtt(req);
  const { gatewayId, tagId } = req.params;
  const { value } = req.body;

  if (value === undefined) {
    return res.status(400).json({ error: 'value is required in request body' });
  }

  try {
    // 1. Verify tag exists and get its config
    const tagRes = await pool.query(
      'SELECT * FROM tags WHERE gateway_id = $1 AND tag_id = $2',
      [gatewayId, tagId]
    );
    if (tagRes.rowCount === 0) {
      return res.status(404).json({ error: `Tag ${tagId} not found` });
    }
    const tag = tagRes.rows[0];

    // 2. Publish MQTT command
    const cmdTopic = `gateway/${gatewayId}/command`;
    const payload = {
      cmd: 'write_tag',
      tagId: tagId,
      value: value
    };
    mqttClient.publish(cmdTopic, JSON.stringify(payload), { qos: 1, retain: false });
    console.log(`📡 Dispatched write_tag command to ${cmdTopic}: ${JSON.stringify(payload)}`);

    // 3. Log event
    await pool.query(
      `INSERT INTO events (gateway_id, event_type, severity, source, message, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        gatewayId,
        'user_action',
        'info',
        'api',
        `User requested tag write: set ${tag.tag_name} (${tagId}) to ${value}`,
        JSON.stringify({ tagId, value, tag_name: tag.tag_name })
      ]
    );

    res.json({ message: 'Write command sent', tagId, value });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;