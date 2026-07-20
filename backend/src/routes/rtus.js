// src/routes/rtus.js
const express = require('express');
const router = express.Router();
const { syncDevices } = require('./configs');

function getPool(req) { return req.app.get('db'); }
function getMqtt(req) { return req.app.get('mqttClient'); }
function getPushConfig(req) { return req.app.get('pushGatewayConfig'); }

// GET all RTUs for a gateway
router.get('/:gatewayId/rtus', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId } = req.params;
  try {
    const result = await pool.query('SELECT * FROM rtus WHERE gateway_id = $1 ORDER BY slave_id', [gatewayId]);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// POST add RTU/TCP device to a gateway
router.post('/:gatewayId/rtus', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId } = req.params;
  const { slave_id, name, protocol, ip_address, port, address, description } = req.body;
  if (slave_id === undefined) return res.status(400).json({ error: 'slave_id required' });

  const devProtocol = protocol || 'RTU';
  const devPort = port !== undefined && port !== null ? Number(port) : (devProtocol === 'TCP' ? 502 : null);

  try {
    const result = await pool.query(
      `INSERT INTO rtus (gateway_id, slave_id, name, protocol, ip_address, port, address, description) 
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [gatewayId, slave_id, name || description, devProtocol, ip_address || null, devPort, address || null, description || null]
    );

    // Log to events table
    await pool.query(
      `INSERT INTO events (gateway_id, event_type, severity, source, message, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [gatewayId, 'rtu_status', 'info', 'api', `Created RTU device: ${name || slave_id} (Slave ID: ${slave_id})`, JSON.stringify(result.rows[0])]
    );

    // Push config to gateway
    const pushConfig = getPushConfig(req);
    if (pushConfig) pushConfig(pool, getMqtt(req), gatewayId);
    syncDevices(pool, getMqtt(req), gatewayId);

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// PUT update a device by ID
router.put('/:id', async (req, res) => {
  const pool = getPool(req);
  const { id } = req.params;
  const { slave_id, name, protocol, ip_address, port, address, description } = req.body;

  try {
    const result = await pool.query(
      `UPDATE rtus 
       SET slave_id = COALESCE($1, slave_id),
           name = COALESCE($2, name),
           protocol = COALESCE($3, protocol),
           ip_address = $4,
           port = $5,
           address = $6,
           description = COALESCE($7, description)
       WHERE id = $8 RETURNING *`,
      [
        slave_id !== undefined ? Number(slave_id) : null,
        name !== undefined ? name : (description !== undefined ? description : null),
        protocol !== undefined ? protocol : null,
        ip_address !== undefined ? ip_address : null,
        port !== undefined && port !== null ? Number(port) : null,
        address !== undefined ? address : null,
        description !== undefined ? description : null,
        id
      ]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Device not found' });

    const updatedDevice = result.rows[0];

    // Log to events table
    await pool.query(
      `INSERT INTO events (gateway_id, event_type, severity, source, message, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [updatedDevice.gateway_id, 'rtu_status', 'info', 'api', `Updated RTU device: ${updatedDevice.name || slave_id} (Slave ID: ${updatedDevice.slave_id})`, JSON.stringify(updatedDevice)]
    );

    // Push config to gateway
    const gatewayId = result.rows[0].gateway_id;
    const pushConfig = getPushConfig(req);
    if (pushConfig) pushConfig(pool, getMqtt(req), gatewayId);
    syncDevices(pool, getMqtt(req), gatewayId);

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// DELETE a device by ID
router.delete('/:id', async (req, res) => {
  const pool = getPool(req);
  const { id } = req.params;
  try {
    const result = await pool.query(
      'DELETE FROM rtus WHERE id = $1 RETURNING *',
      [id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Device not found' });

    const deletedDevice = result.rows[0];

    // Log to events table
    await pool.query(
      `INSERT INTO events (gateway_id, event_type, severity, source, message, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [deletedDevice.gateway_id, 'rtu_status', 'warning', 'api', `Deleted RTU device: ${deletedDevice.name} (Slave ID: ${deletedDevice.slave_id})`, JSON.stringify(deletedDevice)]
    );

    // Push config to gateway
    const gatewayId = result.rows[0].gateway_id;
    const pushConfig = getPushConfig(req);
    if (pushConfig) pushConfig(pool, getMqtt(req), gatewayId);
    syncDevices(pool, getMqtt(req), gatewayId);

    res.json({ deleted: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// DELETE a device by gateway and slaveId (legacy fallback)
router.delete('/:gatewayId/rtus/:slaveId', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId, slaveId } = req.params;
  try {
    const result = await pool.query(
      'DELETE FROM rtus WHERE gateway_id = $1 AND slave_id = $2 RETURNING *',
      [gatewayId, slaveId]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Device not found' });

    const deletedDeviceLegacy = result.rows[0];

    // Log to events table
    await pool.query(
      `INSERT INTO events (gateway_id, event_type, severity, source, message, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [gatewayId, 'rtu_status', 'warning', 'api', `Deleted RTU device: ${deletedDeviceLegacy.name} (Slave ID: ${slaveId})`, JSON.stringify(deletedDeviceLegacy)]
    );

    // Push config to gateway
    const pushConfig = getPushConfig(req);
    if (pushConfig) pushConfig(pool, getMqtt(req), gatewayId);
    syncDevices(pool, getMqtt(req), gatewayId);

    res.json({ deleted: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;