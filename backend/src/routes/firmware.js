// src/routes/firmware.js
const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const multer = require('multer');

function getPool(req) { return req.app.get('db'); }
function getMqtt(req) { return req.app.get('mqttClient'); }

// Ensure uploads directory exists
const UPLOAD_DIR = path.join(__dirname, '../../uploads/firmware');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ts = Date.now();
    cb(null, `${ts}_${file.originalname}`);
  },
});
const upload = multer({ storage, limits: { fileSize: 4 * 1024 * 1024 } }); // 4MB max

// GET /api/firmware/:gatewayId — list all firmware records for a gateway
router.get('/:gatewayId', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId } = req.params;
  try {
    const result = await pool.query(
      `SELECT * FROM firmware_updates WHERE gateway_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [gatewayId]
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// POST /api/firmware/upload — upload a new firmware binary
router.post('/upload', upload.single('firmware'), async (req, res) => {
  const pool = getPool(req);
  const { version, gateway_id } = req.body;

  if (!req.file) return res.status(400).json({ error: 'No firmware file uploaded' });
  if (!version) return res.status(400).json({ error: 'version is required' });
  if (!gateway_id) return res.status(400).json({ error: 'gateway_id is required' });

  const filePath = `/uploads/firmware/${req.file.filename}`;
  try {
    const result = await pool.query(
      `INSERT INTO firmware_updates (gateway_id, version, file_path, filename, status, rollback_available)
       VALUES ($1, $2, $3, $4, 'pending', false)
       RETURNING *`,
      [gateway_id, version, filePath, req.file.originalname]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// POST /api/firmware/:id/push — trigger OTA push for a specific record
router.post('/:id/push', async (req, res) => {
  const pool = getPool(req);
  const mqttClient = getMqtt(req);
  const { id } = req.params;

  try {
    const result = await pool.query('SELECT * FROM firmware_updates WHERE id = $1', [id]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Firmware record not found' });
    const rec = result.rows[0];

    // Build OTA URL dynamically using incoming request headers and port 80 status
    const requestHost = req.headers.host || 'localhost';
    let hostWithoutPort = requestHost.split(':')[0];
    let port = requestHost.split(':')[1] || '';

    // If request host is loopback, fallback to BACKEND_HOST from env if configured
    if ((hostWithoutPort === 'localhost' || hostWithoutPort === '127.0.0.1') && process.env.BACKEND_HOST) {
      try {
        const u = new URL(process.env.BACKEND_HOST);
        hostWithoutPort = u.hostname;
        if (u.port) {
          port = u.port;
        }
      } catch (e) {
        console.error('Invalid BACKEND_HOST in env:', e);
      }
    }

    const isOtaServerRunning = req.app.get('otaServerRunning') === true;
    const otaUrl = isOtaServerRunning
      ? `http://${hostWithoutPort}/f/${rec.id}`
      : `http://${hostWithoutPort}${port ? ':' + port : ''}/f/${rec.id}`;

    const cmdTopic = `gateway/${rec.gateway_id}/command`;
    const payload = { cmd: 'ota', version: rec.version, url: otaUrl };
    mqttClient.publish(cmdTopic, JSON.stringify(payload), { qos: 1, retain: false });

    // Update status to 'sent' and update created_at to NOW() so it becomes the latest attempt
    await pool.query('UPDATE firmware_updates SET status = $1, created_at = NOW() WHERE id = $2', ['sent', id]);

    res.json({ message: 'OTA command sent', otaUrl, version: rec.version });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// POST /api/firmware/:id/cancel — cancel a pending/in-progress OTA
router.post('/:id/cancel', async (req, res) => {
  const pool = getPool(req);
  const mqttClient = getMqtt(req);
  const { id } = req.params;

  try {
    const result = await pool.query('SELECT * FROM firmware_updates WHERE id = $1', [id]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Firmware record not found' });
    const rec = result.rows[0];

    // Only allow cancelling if still pending/sent/in_progress
    if (!['pending', 'sent', 'in_progress'].includes(rec.status)) {
      return res.status(400).json({ error: `Cannot cancel — current status is '${rec.status}'` });
    }

    // 1. Update DB status to cancelled
    await pool.query('UPDATE firmware_updates SET status = $1 WHERE id = $2', ['cancelled', id]);

    // 2. Send cancel_ota MQTT command to the gateway (catches it before download starts)
    const cmdTopic = `gateway/${rec.gateway_id}/command`;
    mqttClient.publish(cmdTopic, JSON.stringify({ cmd: 'cancel_ota' }), { qos: 1, retain: false });

    // 3. Abort any active HTTP file-download response streaming to the ESP32
    const activeDownloads = req.app.get('activeOtaDownloads') || {};
    const activeRes = activeDownloads[String(id)];
    if (activeRes && !activeRes.writableEnded) {
      try {
        activeRes.socket?.destroy();  // Hard-destroy the TCP socket — causes ECONNABORTED on ESP32
        delete activeDownloads[String(id)];
        req.app.set('activeOtaDownloads', activeDownloads);
        console.log(`🛑 Aborted active OTA download stream for firmware ID ${id} (GW: ${rec.gateway_id})`);
      } catch (abortErr) {
        console.warn(`⚠️ Error aborting OTA download for ID ${id}:`, abortErr);
      }
    }

    console.log(`🚫 OTA cancelled for firmware ID ${id} (v${rec.version}, GW: ${rec.gateway_id})`);
    res.json({ message: 'OTA cancelled', id, version: rec.version });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// PUT /api/firmware/:id — update firmware status (called by gateway callback)
router.put('/:id', async (req, res) => {
  const pool = getPool(req);
  const { id } = req.params;
  const { status } = req.body;

  try {
    const applied_at = status === 'applied' ? new Date().toISOString() : null;
    const result = await pool.query(
      'UPDATE firmware_updates SET status = $1, applied_at = COALESCE($2::timestamptz, applied_at) WHERE id = $3 RETURNING *',
      [status, applied_at, id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Not found' });
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// DELETE /api/firmware/:id — delete a firmware record and its binary file
router.delete('/:id', async (req, res) => {
  const pool = getPool(req);
  const { id } = req.params;
  try {
    const result = await pool.query('SELECT * FROM firmware_updates WHERE id = $1', [id]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Firmware record not found' });
    const rec = result.rows[0];

    // Delete binary file from disk if path exists
    const fullPath = path.join(__dirname, '../../', rec.file_path);
    if (fs.existsSync(fullPath)) {
      try {
        fs.unlinkSync(fullPath);
        console.log(`🗑️ Deleted firmware file from disk: ${fullPath}`);
      } catch (fileErr) {
        console.error(`⚠️ Failed to delete firmware file from disk: ${fullPath}`, fileErr);
      }
    }

    // Delete database record
    await pool.query('DELETE FROM firmware_updates WHERE id = $1', [id]);
    res.json({ message: 'Firmware record and file deleted successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;

