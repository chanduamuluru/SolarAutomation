// src/routes/configs.js
const express = require('express');
const router = express.Router();

function getPool(req) {
  return req.app.get('db');
}
function getMqtt(req) {
  return req.app.get('mqttClient');
}

// Helper: Sync Devices to MQTT
async function syncDevices(pool, mqttClient, gatewayId) {
  try {
    const result = await pool.query(
      `SELECT name, slave_id as "slaveId", protocol, polling_interval as "pollingInterval", enabled
       FROM rtus 
       WHERE gateway_id = $1`,
      [gatewayId]
    );
    const payload = {
      version: Date.now(),
      devices: result.rows.map(r => ({
        name: r.name,
        slaveId: r.slaveId,
        protocol: r.protocol,
        pollingInterval: r.pollingInterval,
        enabled: r.enabled
      }))
    };
    mqttClient.publish(`pts/${gatewayId}/config/devices`, JSON.stringify(payload), { retain: true });
    console.log(`📡 Synced Devices config for ${gatewayId}`);
  } catch (err) {
    console.error('Failed to sync devices to MQTT:', err);
  }
}

// Helper: Sync Tags to MQTT
async function syncTags(pool, mqttClient, gatewayId) {
  try {
    const result = await pool.query(
      `SELECT tag_id as "tagId", slave_id as "slaveId", address, datatype, scaling_factor as "scaling", unit, permission, polling_group as "group", reg_count as "regCount"
       FROM tags 
       WHERE gateway_id = $1`,
      [gatewayId]
    );
    const payload = {
      version: Date.now(),
      tags: result.rows.map(r => ({
        tagId: r.tagId,
        slaveId: r.slaveId,
        address: r.address,
        datatype: r.datatype,
        scaling: Number(r.scaling),
        unit: r.unit || "",
        permission: r.permission || "RW",
        group: r.group || "default",
        regCount: r.regCount || 1
      }))
    };
    mqttClient.publish(`pts/${gatewayId}/config/tags`, JSON.stringify(payload), { retain: true });
    console.log(`📡 Synced Tags config for ${gatewayId}`);
  } catch (err) {
    console.error('Failed to sync tags to MQTT:', err);
  }
}

// Helper: Sync Alarms to MQTT (retained config topic + live command)
async function syncAlarms(pool, mqttClient, gatewayId) {
  try {
    const result = await pool.query(
      `SELECT tag_id as "tagId", high_limit as "highLimit", low_limit as "lowLimit",
              deadband, severity, enabled, notification_topic as "customTopic"
       FROM alarm_rules 
       WHERE gateway_id = $1`,
      [gatewayId]
    );
    const rules = result.rows.map(r => ({
      tagId: r.tagId,
      highLimit: r.highLimit !== null ? Number(r.highLimit) : null,
      lowLimit: r.lowLimit !== null ? Number(r.lowLimit) : null,
      deadband: Number(r.deadband),
      severity: r.severity,
      enabled: r.enabled,
      notifyMqtt: true,
      customTopic: r.customTopic || null
    }));

    // 1. Retained config topic (for boot-time reference)
    const retainedPayload = { version: Date.now(), alarms: rules };
    mqttClient.publish(`pts/${gatewayId}/config/alarms`, JSON.stringify(retainedPayload), { retain: true });

    // 2. Live command — ESP32 setalarms handler hot-reloads immediately
    const cmdPayload = { cmd: 'setalarms', rules };
    mqttClient.publish(`gateway/${gatewayId}/command`, JSON.stringify(cmdPayload));

    console.log(`📡 Synced ${rules.length} alarm rule(s) for ${gatewayId} (retained + command)`);
  } catch (err) {
    console.error('Failed to sync alarms to MQTT:', err);
  }
}


// Helper: Sync Network to MQTT
async function syncNetwork(pool, mqttClient, gatewayId) {
  try {
    const result = await pool.query('SELECT * FROM network_config WHERE gateway_id = $1', [gatewayId]);
    if (result.rowCount > 0) {
      const config = result.rows[0];
      const payload = {
        ipMode: config.ip_mode,
        ip: config.static_ip || "",
        subnet: config.subnet_mask || "",
        gateway: config.gateway_ip || "",
        dns: config.dns_server || "",
        hostname: config.hostname || "",
        ntp: config.ntp_server || "pool.ntp.org"
      };
      mqttClient.publish(`pts/${gatewayId}/config/network`, JSON.stringify(payload), { retain: true });
      console.log(`📡 Synced Network config for ${gatewayId}`);
    }
  } catch (err) {
    console.error('Failed to sync network config to MQTT:', err);
  }
}

// Helper: Sync MQTT Settings to MQTT
async function syncMqtt(pool, mqttClient, gatewayId) {
  try {
    const result = await pool.query('SELECT * FROM mqtt_config WHERE gateway_id = $1', [gatewayId]);
    if (result.rowCount > 0) {
      const config = result.rows[0];
      const payload = {
        broker: config.broker_address,
        port: config.port,
        username: config.username || "",
        password: config.password || "",
        clientId: config.client_id || gatewayId,
        qos: config.qos,
        retain: config.retain_flag
      };
      mqttClient.publish(`pts/${gatewayId}/config/mqtt`, JSON.stringify(payload), { retain: true });
      console.log(`📡 Synced MQTT config for ${gatewayId}`);
    }
  } catch (err) {
    console.error('Failed to sync MQTT config to MQTT:', err);
  }
}

// GET Network Settings
router.get('/:gatewayId/network', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId } = req.params;
  try {
    const result = await pool.query('SELECT * FROM network_config WHERE gateway_id = $1', [gatewayId]);
    if (result.rowCount === 0) {
      return res.json({ gateway_id: gatewayId, ip_mode: 'DHCP', hostname: 'pts-gateway', ntp_server: 'pool.ntp.org' });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// PUT Network Settings
router.put('/:gatewayId/network', async (req, res) => {
  const pool = getPool(req);
  const mqttClient = getMqtt(req);
  const { gatewayId } = req.params;
  const { ip_mode, static_ip, subnet_mask, gateway_ip, dns_server, hostname, ntp_server } = req.body;

  try {
    const result = await pool.query(
      `INSERT INTO network_config (gateway_id, ip_mode, static_ip, subnet_mask, gateway_ip, dns_server, hostname, ntp_server)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (gateway_id) DO UPDATE SET
         ip_mode = EXCLUDED.ip_mode,
         static_ip = EXCLUDED.static_ip,
         subnet_mask = EXCLUDED.subnet_mask,
         gateway_ip = EXCLUDED.gateway_ip,
         dns_server = EXCLUDED.dns_server,
         hostname = EXCLUDED.hostname,
         ntp_server = EXCLUDED.ntp_server
       RETURNING *`,
      [gatewayId, ip_mode, static_ip, subnet_mask, gateway_ip, dns_server, hostname, ntp_server]
    );

    // Sync retained config topic (for ESP32 boot-time reference)
    await syncNetwork(pool, mqttClient, gatewayId);

    // Also push live command so the running ESP32 applies it immediately
    const cmdPayload = {
      cmd: 'setnetwork',
      ipMode: ip_mode,
      staticIP: static_ip || '',
      subnetMask: subnet_mask || '255.255.255.0',
      gatewayIP: gateway_ip || '',
      primaryDNS: dns_server || '8.8.8.8',
      hostname: hostname || 'esp32-gateway',
      ntpServer: ntp_server || 'pool.ntp.org'
    };
    mqttClient.publish(`gateway/${gatewayId}/command`, JSON.stringify(cmdPayload));
    console.log(`📡 Pushed setnetwork command to gateway/${gatewayId}/command`);

    // Log to events table
    await pool.query(
      `INSERT INTO events (gateway_id, event_type, severity, source, message, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [gatewayId, 'config_change', 'info', 'api', `Updated network configuration`, JSON.stringify(result.rows[0])]
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});


// GET MQTT settings
router.get('/:gatewayId/mqtt', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId } = req.params;
  try {
    const result = await pool.query('SELECT * FROM mqtt_config WHERE gateway_id = $1', [gatewayId]);
    if (result.rowCount === 0) {
      return res.json({ gateway_id: gatewayId, broker_address: '192.168.96.78', port: 1883, client_id: gatewayId, qos: 1, retain_flag: false });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// PUT MQTT settings
router.put('/:gatewayId/mqtt', async (req, res) => {
  const pool = getPool(req);
  const mqttClient = getMqtt(req);
  const { gatewayId } = req.params;
  const { broker_address, port, username, password, client_id, qos, retain_flag } = req.body;

  try {
    const result = await pool.query(
      `INSERT INTO mqtt_config (gateway_id, broker_address, port, username, password, client_id, qos, retain_flag)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (gateway_id) DO UPDATE SET
         broker_address = EXCLUDED.broker_address,
         port = EXCLUDED.port,
         username = EXCLUDED.username,
         password = EXCLUDED.password,
         client_id = EXCLUDED.client_id,
         qos = EXCLUDED.qos,
         retain_flag = EXCLUDED.retain_flag
       RETURNING *`,
      [gatewayId, broker_address, Number(port), username, password, client_id, Number(qos), retain_flag]
    );

    await syncMqtt(pool, mqttClient, gatewayId);

    // Log to events table
    await pool.query(
      `INSERT INTO events (gateway_id, event_type, severity, source, message, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [gatewayId, 'config_change', 'info', 'api', `Updated MQTT broker connection settings`, JSON.stringify({ broker_address, port, username, client_id, qos, retain_flag })]
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET System Health Config
router.get('/:gatewayId/system', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId } = req.params;
  try {
    const result = await pool.query('SELECT * FROM system_config WHERE gateway_id = $1', [gatewayId]);
    if (result.rowCount === 0) {
      return res.json({ gateway_id: gatewayId, heartbeat_interval: 5000, offline_timeout: 45000, retry_count: 3, communication_timeout: 2000 });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// PUT System Health Config
router.put('/:gatewayId/system', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId } = req.params;
  const { heartbeat_interval, offline_timeout, retry_count, communication_timeout } = req.body;
  try {
    const result = await pool.query(
      `INSERT INTO system_config (gateway_id, heartbeat_interval, offline_timeout, retry_count, communication_timeout)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (gateway_id) DO UPDATE SET
         heartbeat_interval = EXCLUDED.heartbeat_interval,
         offline_timeout = EXCLUDED.offline_timeout,
         retry_count = EXCLUDED.retry_count,
         communication_timeout = EXCLUDED.communication_timeout
       RETURNING *`,
      [gatewayId, Number(heartbeat_interval), Number(offline_timeout), Number(retry_count), Number(communication_timeout)]
    );
    // Log to events table
    await pool.query(
      `INSERT INTO events (gateway_id, event_type, severity, source, message, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [gatewayId, 'config_change', 'info', 'api', `Updated system health timeout parameters`, JSON.stringify(result.rows[0])]
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET Historical configs
router.get('/:gatewayId/historical', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId } = req.params;
  try {
    const result = await pool.query('SELECT * FROM historical_config WHERE gateway_id = $1', [gatewayId]);
    if (result.rowCount === 0) {
      return res.json({ gateway_id: gatewayId, sampling_interval: 5000, retention_period_days: 30 });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// PUT Historical configs
router.put('/:gatewayId/historical', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId } = req.params;
  const { sampling_interval, retention_period_days, storage_settings } = req.body;
  try {
    const result = await pool.query(
      `INSERT INTO historical_config (gateway_id, sampling_interval, retention_period_days, storage_settings)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (gateway_id) DO UPDATE SET
         sampling_interval = EXCLUDED.sampling_interval,
         retention_period_days = EXCLUDED.retention_period_days,
         storage_settings = EXCLUDED.storage_settings
       RETURNING *`,
      [gatewayId, Number(sampling_interval), Number(retention_period_days), storage_settings || '{}']
    );
    // Log to events table
    await pool.query(
      `INSERT INTO events (gateway_id, event_type, severity, source, message, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [gatewayId, 'config_change', 'info', 'api', `Updated historical sampling interval settings`, JSON.stringify(result.rows[0])]
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET Alarm Rules
router.get('/:gatewayId/alarms/rules', async (req, res) => {
  const pool = getPool(req);
  const { gatewayId } = req.params;
  try {
    const result = await pool.query('SELECT * FROM alarm_rules WHERE gateway_id = $1 ORDER BY tag_id', [gatewayId]);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// POST Alarm Rule
router.post('/:gatewayId/alarms/rules', async (req, res) => {
  const pool = getPool(req);
  const mqttClient = getMqtt(req);
  const { gatewayId } = req.params;
  const { tag_id, high_limit, low_limit, deadband, severity, enabled, notification_topic } = req.body;

  try {
    const result = await pool.query(
      `INSERT INTO alarm_rules (gateway_id, tag_id, high_limit, low_limit, deadband, severity, enabled, notification_topic)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        gatewayId,
        tag_id,
        high_limit !== undefined ? Number(high_limit) : null,
        low_limit !== undefined ? Number(low_limit) : null,
        deadband !== undefined ? Number(deadband) : 0,
        severity,
        enabled !== undefined ? enabled : true,
        notification_topic
      ]
    );

    await syncAlarms(pool, mqttClient, gatewayId);

    // Log to events table
    await pool.query(
      `INSERT INTO events (gateway_id, event_type, severity, source, message, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [gatewayId, 'config_change', 'info', 'api', `Created alarm rule for tag: ${tag_id}`, JSON.stringify(result.rows[0])]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// PUT Alarm Rule
router.put('/:gatewayId/alarms/rules/:id', async (req, res) => {
  const pool = getPool(req);
  const mqttClient = getMqtt(req);
  const { gatewayId, id } = req.params;
  const { high_limit, low_limit, deadband, severity, enabled, notification_topic } = req.body;

  try {
    const result = await pool.query(
      `UPDATE alarm_rules SET
         high_limit = $1,
         low_limit = $2,
         deadband = $3,
         severity = $4,
         enabled = $5,
         notification_topic = $6
       WHERE id = $7 AND gateway_id = $8
       RETURNING *`,
      [
        high_limit !== undefined ? Number(high_limit) : null,
        low_limit !== undefined ? Number(low_limit) : null,
        deadband !== undefined ? Number(deadband) : 0,
        severity,
        enabled,
        notification_topic,
        id,
        gatewayId
      ]
    );

    if (result.rowCount === 0) return res.status(404).json({ error: 'Alarm rule not found' });

    await syncAlarms(pool, mqttClient, gatewayId);

    // Log to events table
    await pool.query(
      `INSERT INTO events (gateway_id, event_type, severity, source, message, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [gatewayId, 'config_change', 'info', 'api', `Updated alarm rule ID ${id}`, JSON.stringify(result.rows[0])]
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// DELETE Alarm Rule
router.delete('/:gatewayId/alarms/rules/:id', async (req, res) => {
  const pool = getPool(req);
  const mqttClient = getMqtt(req);
  const { gatewayId, id } = req.params;

  try {
    const result = await pool.query('DELETE FROM alarm_rules WHERE id = $1 AND gateway_id = $2 RETURNING *', [id, gatewayId]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Alarm rule not found' });

    await syncAlarms(pool, mqttClient, gatewayId);

    // Log to events table
    await pool.query(
      `INSERT INTO events (gateway_id, event_type, severity, source, message, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [gatewayId, 'config_change', 'warning', 'api', `Deleted alarm rule ID ${id} (Tag: ${result.rows[0].tag_id})`, JSON.stringify(result.rows[0])]
    );

    res.json({ success: true, deleted: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = {
  router,
  syncDevices,
  syncTags,
  syncAlarms,
  syncNetwork,
  syncMqtt
};