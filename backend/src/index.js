// src/index.js

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const { Pool } = require('pg');
const mqtt = require('mqtt');
const http = require('http');
const { Server } = require('socket.io');

const path = require('path');
const app = express();
app.use(cors());
app.use(bodyParser.json());
// Serve firmware binaries for OTA download
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// PostgreSQL pool
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  keepAlive: true,
  keepAliveInitialDelayMillis: 10000,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => {
  console.error('Unexpected error on idle pg client', err);
});

// Custom firmware download endpoint to track OTA status
const fs = require('fs');
app.get('/uploads/firmware/:filename', async (req, res, next) => {
  const { filename } = req.params;
  const filePath = path.join(__dirname, '../uploads/firmware', filename);

  if (fs.existsSync(filePath)) {
    res.download(filePath, async (err) => {
      if (!err) {
        console.log(`📡 Firmware file downloaded successfully: ${filename}`);
        try {
          await pool.query(
            `UPDATE firmware_updates SET status = 'applied', applied_at = NOW() WHERE file_path LIKE $1`,
            [`%/${filename}`]
          );
          console.log(`✅ Updated database status to 'applied' for firmware: ${filename}`);
        } catch (dbErr) {
          console.error('Failed to update firmware status on download success:', dbErr);
        }
      } else {
        console.error(`❌ Error downloading firmware file: ${filename}`, err);
      }
    });
  } else {
    res.status(404).send('File not found');
  }
});

// Shared registry: firmwareId → active Express response (for cancel-abort support)
app.set('activeOtaDownloads', {});

// Short URL endpoint for OTA download to support old 1.0.0 firmware with 128-byte MQTT buffer
app.get('/f/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pool.query('SELECT * FROM firmware_updates WHERE id = $1', [id]);
    if (result.rowCount === 0) {
      return res.status(404).send('Firmware not found');
    }
    const rec = result.rows[0];

    // Check if this OTA was cancelled before download started
    if (rec.status === 'cancelled') {
      console.log(`🚫 Firmware ID ${id} is cancelled — rejecting download from ${req.ip}`);
      return res.status(410).send('OTA cancelled by operator');
    }

    const filePath = path.join(__dirname, '..', rec.file_path);
    if (!fs.existsSync(filePath)) return res.status(404).send('File not found');

    // Register this active response so cancel endpoint can abort it
    const activeDownloads = app.get('activeOtaDownloads') || {};
    activeDownloads[String(id)] = res;
    app.set('activeOtaDownloads', activeDownloads);
    console.log(`⬇️  Firmware (ID: ${id}) v${rec.version} download started from ${req.ip}`);

    res.download(filePath, async (err) => {
      // Cleanup registry entry regardless of outcome
      const downloads = app.get('activeOtaDownloads') || {};
      delete downloads[String(id)];
      app.set('activeOtaDownloads', downloads);

      if (!err) {
        console.log(`📡 Firmware (ID: ${id}) downloaded successfully: ${rec.filename}`);
        try {
          // Only mark applied if still in a non-cancelled state
          await pool.query(
            `UPDATE firmware_updates SET status = 'applied', applied_at = NOW()
             WHERE id = $1 AND status NOT IN ('cancelled')`,
            [id]
          );
          console.log(`✅ Updated database status to 'applied' for firmware ID: ${id}`);
        } catch (dbErr) {
          console.error('Failed to update firmware status on download success:', dbErr);
        }
      } else if (err.code === 'ECONNABORTED' || err.code === 'ECONNRESET') {
        console.log(`🛑 Firmware (ID: ${id}) download aborted (cancelled or disconnected)`);
      } else {
        console.error(`❌ Error downloading firmware file: ${rec.filename}`, err);
      }
    });
  } catch (err) {
    console.error(err);
    res.status(500).send('Database error');
  }
});

// MQTT client
const mqttClient = mqtt.connect(process.env.MQTT_BROKER_URL);

mqttClient.on('connect', () => {
  console.log('✅ Connected to MQTT broker');
});

mqttClient.on('error', (err) => {
  console.error('❌ MQTT Client Error:', err);
});

mqttClient.on('reconnect', () => {
  console.log('🔄 MQTT Client Reconnecting...');
});

mqttClient.on('close', () => {
  console.log('🔌 MQTT Client Connection Closed');
});

// Helper to generate and push gateway configuration via MQTT
async function pushGatewayConfig(pool, mqttClient, gatewayId) {
  try {
    // Check if the gateway actually exists in the database
    const gwCheck = await pool.query('SELECT 1 FROM gateways WHERE gateway_id = $1', [gatewayId]);
    if (gwCheck.rowCount === 0) {
      const defaultName = `Gateway (${gatewayId})`;
      await pool.query(
        `INSERT INTO gateways (gateway_id, name, location, status, last_seen)
         VALUES ($1, $2, $3, $4, NOW())`,
        [gatewayId, defaultName, 'Auto Registered', 'online']
      );
      console.log(`[Auto-Registration] Registered new gateway on config request: ${gatewayId}`);

      // Log status change to events
      await pool.query(
        `INSERT INTO events (gateway_id, event_type, severity, source, message) 
         VALUES ($1, $2, $3, $4, $5)`,
        [gatewayId, 'mqtt_status', 'info', 'system', `New gateway board registered via config request - status ONLINE`]
      );
    }

    const result = await pool.query(
      `SELECT t.slave_id, t.tag_id, t.tag_name, t.address, t.datatype, t.scan_rate, t.unit, t.reg_count,
              COALESCE(r.protocol, 'RTU') as protocol, r.ip_address, COALESCE(r.port, 502) as port
       FROM tags t
       LEFT JOIN rtus r ON t.gateway_id = r.gateway_id AND t.slave_id = r.slave_id
       WHERE t.gateway_id = $1`,
      [gatewayId]
    );

    const tags = result.rows.map(row => ({
      tagId: row.tag_id,
      name: row.tag_name,
      slaveId: row.slave_id,
      address: row.address,
      datatype: row.datatype,
      scanRateMs: row.scan_rate,
      unit: row.unit || "",
      protocol: row.protocol,
      ipAddress: row.ip_address || "",
      port: row.port,
      regCount: row.reg_count || 1
    }));

    const configPayload = {
      gatewayId: gatewayId,
      tags: tags
    };

    const topic = `gateway/${gatewayId}/config`;
    mqttClient.publish(topic, JSON.stringify(configPayload), { retain: true });
    console.log(`📡 Pushed configuration to ${topic} (${tags.length} tags)`);
  } catch (err) {
    console.error(`❌ Failed to push gateway config for ${gatewayId}:`, err);
  }
}

// Re-push any pending ('sent') OTA update to a gateway that just reconnected.
// Called from requestConfig handler — runs after every MQTT reconnect.
async function pushPendingOta(pool, mqttClient, gatewayId, app) {
  try {
    const result = await pool.query(
      `SELECT * FROM firmware_updates 
       WHERE gateway_id = $1 
         AND status IN ('sent', 'in_progress') 
         AND created_at > (
           SELECT COALESCE(MAX(created_at), '1970-01-01 00:00:00+00'::timestamptz) 
           FROM firmware_updates 
           WHERE gateway_id = $1 AND status = 'applied'
         )
       ORDER BY created_at DESC LIMIT 1`,
      [gatewayId]
    );
    if (result.rowCount === 0) return; // No pending OTA

    const rec = result.rows[0];
    const isOtaServerRunning = app.get('otaServerRunning') === true;
    const backendHost = process.env.BACKEND_HOST
      ? new URL(process.env.BACKEND_HOST).hostname
      : 'localhost';
    const otaUrl = isOtaServerRunning
      ? `http://${backendHost}/f/${rec.id}`
      : `http://${backendHost}:3000/f/${rec.id}`;

    const cmdTopic = `gateway/${gatewayId}/command`;
    const payload = { cmd: 'ota', version: rec.version, url: otaUrl };
    mqttClient.publish(cmdTopic, JSON.stringify(payload), { qos: 1, retain: false });
    console.log(`🔁 Re-pushed pending OTA v${rec.version} (ID: ${rec.id}) to ${gatewayId} → ${otaUrl}`);
  } catch (err) {
    console.error(`❌ Failed to re-push OTA for ${gatewayId}:`, err);
  }
}

// Store shared objects in app locals for routers
app.set('db', pool);
app.set('mqttClient', mqttClient);
app.set('pushGatewayConfig', pushGatewayConfig);

// WebSocket (Socket.IO) for live telemetry
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
});

io.on('connection', (socket) => {
  console.log('Client connected for live telemetry');
});

// Subscribe to telemetry, heartbeat, and config request topics
mqttClient.subscribe('gateway/+/data');
mqttClient.subscribe('gateway/+/heartbeat');
mqttClient.subscribe('gateway/+/requestConfig');
mqttClient.subscribe('gateway/+/otaprogress');

function isValidTelemetryValue(val) {
  if (val === undefined || val === null) return false;
  if (typeof val === 'string') {
    const trimmed = val.trim().toLowerCase();
    if (trimmed === '<nil>' || trimmed === 'nan' || trimmed === 'null') return false;
  }
  return true;
}

function getTelemetryValue(val) {
  const num = Number(val);
  return (!isNaN(num) && isFinite(num) && val !== '') ? num : val;
}

mqttClient.on('message', async (topic, message) => {
  // Expected topics: gateway/{gatewayId}/data or /heartbeat or /requestConfig
  const parts = topic.split('/');
  const gatewayId = parts[1];
  const type = parts[2];
  const payload = message.toString();

  if (type === 'data') {
    try {
      const data = JSON.parse(payload);

      // Sanitise timestamps: if NTP fails to sync on the ESP32, it will send a timestamp near 1970.
      // We check if the timestamp is less than Year 2020 (1577836800000 ms). If so, we fallback to current server time.
      const MIN_VALID_TIMESTAMP = 1577836800000;
      const rawTimestamp = Number(data.timestamp);
      const timestamp = (data.timestamp && rawTimestamp > MIN_VALID_TIMESTAMP)
        ? new Date(rawTimestamp)
        : new Date();

      if (data.type === 'ALARM' || data.type === 'ALARM_CLEAR') {
        const rawAlarmTs = Number(data.ts);
        const eventTimestamp = (data.ts && rawAlarmTs > MIN_VALID_TIMESTAMP)
          ? new Date(rawAlarmTs)
          : new Date();
        const severity = data.severity ? data.severity.toLowerCase() : 'info';

        // 1. Insert into events table
        const eventQuery = `
          INSERT INTO events (gateway_id, event_type, severity, source, message, details, timestamp)
          VALUES ($1, $2, $3, $4, $5, $6, $7)
        `;
        const details = {
          tagId: data.tagId,
          type: data.type,
          cleared: data.cleared || false
        };
        await pool.query(eventQuery, [
          gatewayId,
          'alarm',
          severity,
          'gateway',
          data.message || '',
          JSON.stringify(details),
          eventTimestamp
        ]);

        // 2. Insert into alarms table
        const alarmQuery = `
          INSERT INTO alarms (gateway_id, tag_id, severity, message, timestamp)
          VALUES ($1, $2, $3, $4, $5)
        `;
        await pool.query(alarmQuery, [
          gatewayId,
          data.tagId || '',
          data.severity || 'WARNING',
          data.message || '',
          eventTimestamp
        ]);

        // Broadcast websocket event
        io.emit('alarm', {
          gatewayId,
          type: data.type,
          tagId: data.tagId,
          severity,
          message: data.message,
          timestamp: eventTimestamp.toISOString()
        });
      } else if (data.tag && data.value !== undefined) {
        // Format 1: Single tag telemetry
        if (!isValidTelemetryValue(data.value)) {
          // Silent ignore for Go-bridge mock nil payloads to keep logs clean
          return;
        }
        const query = `INSERT INTO telemetry (gateway_id, tag_id, value, timestamp) VALUES ($1, $2, $3, $4)`;
        await pool.query(query, [gatewayId, data.tag, data.value, timestamp]);

        io.emit('telemetry', {
          gatewayId,
          tag: String(data.tag),
          value: getTelemetryValue(data.value),
          timestamp: timestamp.toISOString()
        });
      } else if (data.values) {
        // Format 2: Multiple tags telemetry
        const insertPromises = Object.entries(data.values)
          .filter(([_, value]) => isValidTelemetryValue(value))
          .map(async ([tagId, value]) => {
            const query = `INSERT INTO telemetry (gateway_id, tag_id, value, timestamp) VALUES ($1, $2, $3, $4)`;
            await pool.query(query, [gatewayId, tagId, value, timestamp]);

            io.emit('telemetry', {
              gatewayId,
              tag: String(tagId),
              value: getTelemetryValue(value),
              timestamp: timestamp.toISOString()
            });
          });
        await Promise.all(insertPromises);
      }
    } catch (e) {
      console.error('Invalid telemetry payload error:', e);
      console.error('Raw payload was:', payload);
      console.error('Topic was:', topic);
    }
  } else if (type === 'heartbeat') {
    try {
      const data = JSON.parse(payload);

      // Get previous status to see if it changed
      const prevStatusResult = await pool.query(`SELECT status, firmware_version FROM gateways WHERE gateway_id = $1`, [gatewayId]);
      const hasPrev = prevStatusResult.rowCount > 0;
      const prevStatus = hasPrev ? prevStatusResult.rows[0].status : null;
      const prevFwVersion = hasPrev ? prevStatusResult.rows[0].firmware_version : null;

      if (!hasPrev) {
        // Auto register new gateway
        const defaultName = `Gateway (${gatewayId})`;
        await pool.query(
          `INSERT INTO gateways (gateway_id, name, location, status, last_seen, ip_address, firmware_version)
           VALUES ($1, $2, $3, $4, NOW(), $5, $6)`,
          [gatewayId, defaultName, 'Auto Registered', 'online', data.ip || null, data.fw || null]
        );
        console.log(`[Auto-Registration] Registered new gateway from heartbeat: ${gatewayId}`);

        // Log status change to events
        await pool.query(
          `INSERT INTO events (gateway_id, event_type, severity, source, message) 
           VALUES ($1, $2, $3, $4, $5)`,
          [gatewayId, 'mqtt_status', 'info', 'system', `New gateway board registered from heartbeat - status ONLINE`]
        );
      } else {
        // Update gateway last_seen, status, ip_address, and firmware_version
        await pool.query(
          `UPDATE gateways 
           SET status = $1, 
               last_seen = NOW(), 
               ip_address = COALESCE($3, ip_address), 
               firmware_version = COALESCE($4, firmware_version) 
           WHERE gateway_id = $2`, 
          ['online', gatewayId, data.ip || null, data.fw || null]
        );

        if (prevStatus !== 'online') {
          // Log status change to events
          await pool.query(
            `INSERT INTO events (gateway_id, event_type, severity, source, message) 
             VALUES ($1, $2, $3, $4, $5)`,
            [gatewayId, 'mqtt_status', 'info', 'system', `Gateway connected - status updated to ONLINE`]
          );
        }
      }

      if (data.fw) {
        // Find any firmware record for this gateway and version
        const pendingUpdates = await pool.query(
          `SELECT * FROM firmware_updates 
           WHERE gateway_id = $1 AND version = $2 AND status IN ('sent', 'in_progress', 'applied', 'pending')
           ORDER BY created_at DESC LIMIT 1`,
          [gatewayId, data.fw]
        );
        if (pendingUpdates.rowCount > 0) {
          const updateRecord = pendingUpdates.rows[0];
          // Mark other active ('sent' or 'in_progress') updates as 'sent' (since this one is applied)
          await pool.query(
            `UPDATE firmware_updates SET status = 'sent' 
             WHERE gateway_id = $1 AND id != $2 AND status IN ('sent', 'in_progress')`,
            [gatewayId, updateRecord.id]
          );
          // Only update to applied if not already applied
          if (updateRecord.status !== 'applied') {
            await pool.query(
              `UPDATE firmware_updates SET status = 'applied', applied_at = NOW() WHERE id = $1`,
              [updateRecord.id]
            );
          }
        } else {
          // If untracked version, mark any active ('sent', 'in_progress') updates as 'sent'
          await pool.query(
            `UPDATE firmware_updates SET status = 'sent' WHERE gateway_id = $1 AND status IN ('sent', 'in_progress')`,
            [gatewayId]
          );
        }

        // Log firmware updated event if version changed or matches update record version
        if (prevFwVersion !== data.fw) {
          const recentLog = await pool.query(
            `SELECT 1 FROM events 
             WHERE gateway_id = $1 AND event_type = 'firmware' 
               AND message = $2 AND timestamp > NOW() - INTERVAL '1 minute'`,
            [gatewayId, `Firmware updated to v${data.fw}`]
          );
          if (recentLog.rowCount === 0) {
            await pool.query(
              `INSERT INTO events (gateway_id, event_type, severity, source, message) 
               VALUES ($1, $2, $3, $4, $5)`,
              [gatewayId, 'firmware', 'success', 'system', `Firmware updated to v${data.fw}`]
            );
            console.log(`✅ Logged event: Firmware updated to v${data.fw}`);
          }
        }
      }

      if (prevStatus !== 'online') {
        await pool.query(
          `INSERT INTO events (gateway_id, event_type, severity, source, message) 
           VALUES ($1, $2, $3, $4, $5)`,
          [gatewayId, 'mqtt_status', 'info', 'system', `Gateway connection established - now ONLINE`]
        );
      }
      // Store health snapshot
      await pool.query(
        `INSERT INTO system_health (gateway_id, cpu_usage, free_heap, wifi_rssi, uptime_s, msg_rate, temperature, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT DO NOTHING`,
        [gatewayId, data.cpu || null, data.freeHeap || null, data.rssi || null,
          data.uptime || null, data.msgRate || null, data.temp || null, 'online']
      );
      io.emit('heartbeat', {
        gatewayId,
        status: 'online',
        temp: data.temp,
        msgRate: data.msgRate,
        cpu: data.cpu,
        rssi: data.rssi,
        freeHeap: data.freeHeap,
        uptime: data.uptime,
        ipAddress: data.ip,
        firmwareVersion: data.fw
      });
    } catch (err) {
      console.error('Heartbeat DB error', err);
    }
  } else if (type === 'otaprogress') {
    try {
      const data = JSON.parse(payload);
      
      // Update DB if failure status is received
      if (data.status === 'failed' || data.progress < 0) {
        const errorMsg = data.error || 'Connection refused or timeout';
        await pool.query(
          `UPDATE firmware_updates 
           SET status = 'sent' 
           WHERE gateway_id = $1 AND version = $2 AND status IN ('sent', 'in_progress')`,
          [gatewayId, data.version]
        );
        // Log event
        await pool.query(
          `INSERT INTO events (gateway_id, event_type, severity, source, message, details) 
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [gatewayId, 'firmware', 'critical', 'system', `Firmware OTA update to v${data.version} failed: ${errorMsg}`, JSON.stringify({ error: errorMsg, version: data.version })]
        );
      } else if (data.status === 'in_progress' || (data.progress > 0 && data.progress < 100)) {
        await pool.query(
          `UPDATE firmware_updates 
           SET status = 'in_progress' 
           WHERE gateway_id = $1 AND version = $2 AND status = 'sent'`,
          [gatewayId, data.version]
        );
      }

      io.emit('otaprogress', {
        gatewayId,
        progress: data.progress,
        status: data.status || (data.progress < 0 ? 'failed' : 'in_progress'),
        error: data.error || null,
        version: data.version
      });
      console.log(`📡 Broadcasted OTA progress/status for ${gatewayId}: ${data.progress}% (status: ${data.status || 'in_progress'})`);
    } catch (err) {
      console.error('Error parsing OTA progress payload', err);
    }
  } else if (type === 'requestConfig') {
    console.log(`🛎️ Received config request from gateway: ${gatewayId}`);
    pushGatewayConfig(pool, mqttClient, gatewayId);
    syncAlarms(pool, mqttClient, gatewayId);
    // Re-push any pending OTA update — gateway just reconnected and missed retained-less commands
    pushPendingOta(pool, mqttClient, gatewayId, app);
  }
});

// Mock discovery endpoint
app.get('/api/discover', (req, res) => {
  const mockData = {
    mqttBrokers: [{ host: 'mock-broker.local', port: 1883, name: 'MockBroker' }],
    rtuSlaves: [1, 2, 3]
  };
  res.json(mockData);
});

// Routes
const gatewayRouter = require('./routes/gateways');
const rtuRouter = require('./routes/rtus');
const tagRouter = require('./routes/tags');
const telemetryRouter = require('./routes/telemetry');
const { router: configRouter, syncAlarms } = require('./routes/configs');
const eventRouter = require('./routes/events');
const userRouter = require('./routes/users');
const firmwareRouter = require('./routes/firmware');

app.use('/api/gateways', gatewayRouter);
app.use('/api/gateways', rtuRouter);
app.use('/api/rtus', rtuRouter);
app.use('/api/gateways', tagRouter);
app.use('/api/telemetry', telemetryRouter);
app.use('/api/gateways', configRouter);
app.use('/api/gateways', eventRouter);
app.use('/api/users', userRouter);
// Firmware: /api/firmware/:gatewayId, /api/firmware/upload, /api/firmware/:id/push
app.use('/api/firmware', firmwareRouter);

// Health snapshots: GET /api/health/:gatewayId?limit=N
app.get('/api/health/:gatewayId', async (req, res) => {
  const { gatewayId } = req.params;
  const limit = Math.min(parseInt(req.query.limit) || 50, 200);
  try {
    const result = await pool.query(
      'SELECT * FROM system_health WHERE gateway_id = $1 ORDER BY timestamp DESC LIMIT $2',
      [gatewayId, limit]
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// Simple health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

// Periodic check to mark gateways as offline due to inactivity
setInterval(async () => {
  try {
    const result = await pool.query(`
      UPDATE gateways g
      SET status = 'offline'
      WHERE g.status = 'online'
        AND (g.last_seen IS NULL OR g.last_seen < NOW() - INTERVAL '1 millisecond' * COALESCE(
          (SELECT offline_timeout FROM system_config sc WHERE sc.gateway_id = g.gateway_id),
          45000
        ))
      RETURNING gateway_id
    `);

    for (const row of result.rows) {
      console.log(`📡 Gateway ${row.gateway_id} marked OFFLINE due to inactivity`);

      // Log to events table
      await pool.query(
        `INSERT INTO events (gateway_id, event_type, severity, source, message) 
         VALUES ($1, $2, $3, $4, $5)`,
        [row.gateway_id, 'mqtt_status', 'critical', 'system', `Gateway connection lost - marked OFFLINE due to inactivity`]
      );

      io.emit('heartbeat', {
        gatewayId: row.gateway_id,
        status: 'offline'
      });
    }
  } catch (err) {
    console.error('❌ Error checking offline gateways:', err);
  }
}, 5000);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Backend server listening on port ${PORT}`);
});

// Secondary HTTP server on port 80 for OTA firmware updates to bypass ESP32 port parsing bugs
try {
  const otaServer = http.createServer(app);
  otaServer.listen(80, () => {
    console.log('📡 Secondary OTA Server listening on port 80');
    app.set('otaServerRunning', true);
  });
  otaServer.on('error', (err) => {
    console.error('⚠️ Could not start secondary OTA Server on port 80:', err.message);
    app.set('otaServerRunning', false);
  });
} catch (err) {
  console.error('⚠️ Secondary OTA Server setup error:', err);
  app.set('otaServerRunning', false);
}