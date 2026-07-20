// src/routes/gateways.js

const express = require('express');
const router = express.Router();
const { Pool } = require('pg');
const mqtt = require('mqtt');

// Assume pool and mqttClient are injected via app locals
function getPool(req) {
  return req.app.get('db');
}
function getMqtt(req) {
  return req.app.get('mqttClient');
}

// GET all gateways
router.get('/', async (req, res) => {
  const pool = getPool(req);
  try {
    const result = await pool.query('SELECT * FROM gateways ORDER BY id');
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET single gateway by gateway_id
router.get('/:gatewayId', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId } = req.params;
  try {
    const result = await pool.query('SELECT * FROM gateways WHERE gateway_id = $1', [gatewayId]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Gateway not found' });
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// POST create new gateway
router.post('/', async (req, res) => {
  const pool = getPool(req);
  const mqttClient = getMqtt(req);
  const { gateway_id, name, location } = req.body;
  if (!gateway_id || !name) {
    return res.status(400).json({ error: 'gateway_id and name required' });
  }
  try {
    const result = await pool.query(
      'INSERT INTO gateways (gateway_id, name, location) VALUES ($1, $2, $3) RETURNING *',
      [gateway_id, name, location]
    );
    // Notify gateway to request its config
    const configTopic = `gateway/${gateway_id}/requestConfig`;
    mqttClient.publish(configTopic, JSON.stringify({ request: 'config' }));
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// PUT update gateway (name, location)
router.put('/:gatewayId', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId } = req.params;
  const { name, location, status } = req.body;
  try {
    const result = await pool.query(
      'UPDATE gateways SET name = COALESCE($1, name), location = COALESCE($2, location), status = COALESCE($3, status) WHERE gateway_id = $4 RETURNING *',
      [name, location, status, gatewayId]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Gateway not found' });
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// DELETE gateway (cascades to rtus, tags, telemetry)
router.delete('/:gatewayId', async (req, res) => {
  const pool = getPool(req);
  const mqttClient = getMqtt(req);
  const { gatewayId } = req.params;
  try {
    const result = await pool.query('DELETE FROM gateways WHERE gateway_id = $1 RETURNING *', [gatewayId]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Gateway not found' });

    // Clear retained configuration on MQTT broker
    const configTopic = `gateway/${gatewayId}/config`;
    mqttClient.publish(configTopic, '', { retain: true });
    console.log(`🧹 Cleared retained MQTT configuration for deleted gateway: ${gatewayId}`);

    res.json({ deleted: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// PUT update gateway settings (wifi/mqtt/gateway_id) and publish to gateway command topic
router.put('/:gatewayId/settings', async (req, res) => {
  const pool = getPool(req);
  const mqttClient = getMqtt(req);
  const { gatewayId } = req.params;
  const { gateway_id: newGatewayId, wifi_ssid, wifi_password, mqtt_broker, mqtt_port, mqtt_username, mqtt_password } = req.body;

  const targetGatewayId = newGatewayId || gatewayId;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const result = await client.query(
      `UPDATE gateways SET 
        gateway_id = $1,
        wifi_ssid = COALESCE($2, wifi_ssid),
        wifi_password = COALESCE($3, wifi_password),
        mqtt_broker = COALESCE($4, mqtt_broker),
        mqtt_port = COALESCE($5, mqtt_port),
        mqtt_username = COALESCE($6, mqtt_username),
        mqtt_password = COALESCE($7, mqtt_password)
       WHERE gateway_id = $8 RETURNING *`,
      [targetGatewayId, wifi_ssid, wifi_password, mqtt_broker, mqtt_port, mqtt_username, mqtt_password, gatewayId]
    );

    if (result.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Gateway not found' });
    }

    if (newGatewayId && newGatewayId !== gatewayId) {
      await client.query('UPDATE telemetry SET gateway_id = $1 WHERE gateway_id = $2', [newGatewayId, gatewayId]);
      await client.query('UPDATE alarms SET gateway_id = $1 WHERE gateway_id = $2', [newGatewayId, gatewayId]);
    }

    await client.query('COMMIT');

    // Log to events table
    await pool.query(
      `INSERT INTO events (gateway_id, event_type, severity, source, message, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [targetGatewayId, 'user_action', 'info', 'api', `User dispatched configuration update command to gateway`, JSON.stringify({ wifi_ssid, mqtt_broker, mqtt_port })]
    );

    // Send MQTT command to gateway using the old command topic
    const cmdTopic = `gateway/${gatewayId}/command`;
    const payload = {
      cmd: "configure",
      gatewayId: targetGatewayId,
      wifi: {
        ssid: wifi_ssid,
        password: wifi_password
      },
      mqtt: {
        broker: mqtt_broker,
        port: Number(mqtt_port),
        username: mqtt_username,
        password: mqtt_password
      }
    };
    mqttClient.publish(cmdTopic, JSON.stringify(payload));
    res.json(result.rows[0]);
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) { }
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  } finally {
    client.release();
  }
});

// POST /api/gateways/:gatewayId/reset — trigger remote hardware reset (reboot)
router.post('/:gatewayId/reset', async (req, res) => {
  const pool = getPool(req);
  const mqttClient = getMqtt(req);
  const { gatewayId } = req.params;

  try {
    const cmdTopic = `gateway/${gatewayId}/command`;
    const payload = { cmd: 'reset' };
    mqttClient.publish(cmdTopic, JSON.stringify(payload), { qos: 1, retain: false });

    // Log the reset event
    await pool.query(
      `INSERT INTO events (gateway_id, event_type, severity, source, message)
       VALUES ($1, $2, $3, $4, $5)`,
      [gatewayId, 'user_action', 'info', 'api', 'User dispatched reset command to gateway']
    );

    res.json({ message: 'Reset command sent to gateway' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;