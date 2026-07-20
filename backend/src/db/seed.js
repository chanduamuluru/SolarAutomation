const { Pool } = require('pg');
const crypto = require('crypto');
require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

function hashPassword(password) {
  return crypto.createHash('sha256').update(password).digest('hex');
}

async function seed() {
  console.log('🌱 Starting database seeding...');
  const gwId = 'GW-02';

  try {
    // 1. Seed admin user
    const username = 'admin';
    const passwordHash = hashPassword('admin123');

    await pool.query(
      `INSERT INTO users (username, password_hash, role) 
       VALUES ($1, $2, 'admin') 
       ON CONFLICT (username) DO NOTHING`,
      [username, passwordHash]
    );
    console.log('👤 Admin user seeded successfully.');

    // 2. Ensure gateway GW-02 exists in gateways table
    await pool.query(
      `INSERT INTO gateways (gateway_id, name, location, status) 
       VALUES ($1, 'IOCL Main Gateway', 'Substation 1', 'online') 
       ON CONFLICT (gateway_id) DO NOTHING`,
      [gwId]
    );
    console.log('🔌 Gateway registry ensured.');

    // 3. Seed MQTT Config
    await pool.query(
      `INSERT INTO mqtt_config (gateway_id, broker_address, port, client_id, pub_topic_base, sub_topic_base, qos, retain_flag)
       VALUES ($1, '192.168.96.78', 1883, 'GW-02', 'pts/data', 'pts/command', 1, false)
       ON CONFLICT (gateway_id) DO NOTHING`,
      [gwId]
    );
    console.log('📡 Default MQTT settings seeded.');

    // 4. Seed Network Config
    await pool.query(
      `INSERT INTO network_config (gateway_id, ip_mode, hostname, ntp_server)
       VALUES ($1, 'DHCP', 'pts-gateway-02', 'pool.ntp.org')
       ON CONFLICT (gateway_id) DO NOTHING`,
      [gwId]
    );
    console.log('🌐 Default Network settings seeded.');

    // 5. Seed System Health Config
    await pool.query(
      `INSERT INTO system_config (gateway_id, heartbeat_interval, offline_timeout, retry_count, communication_timeout)
       VALUES ($1, 5000, 45000, 3, 2000)
       ON CONFLICT (gateway_id) DO NOTHING`,
      [gwId]
    );
    console.log('💓 System health config seeded.');

    // 6. Seed Historical Configuration
    await pool.query(
      `INSERT INTO historical_config (gateway_id, sampling_interval, retention_period_days)
       VALUES ($1, 5000, 30)
       ON CONFLICT (gateway_id) DO NOTHING`,
      [gwId]
    );
    console.log('📊 Historical storage configuration seeded.');

    // 7. Seed Sample System Events (different event_types and severities)
    const sampleEvents = [
      {
        event_type: 'mqtt_status',
        severity: 'info',
        source: 'system',
        message: 'Gateway connection established - now ONLINE',
        details: null,
        timestamp: new Date(Date.now() - 4 * 3600 * 1000)
      },
      {
        event_type: 'rtu_status',
        severity: 'info',
        source: 'api',
        message: 'Created RTU device: Flowmeter 1 (Slave ID: 1)',
        details: { slave_id: 1, protocol: 'RTU' },
        timestamp: new Date(Date.now() - 3.5 * 3600 * 1000)
      },
      {
        event_type: 'config_change',
        severity: 'info',
        source: 'api',
        message: 'Created tag: FT-101 (Flow Rate)',
        details: { tag_id: 'FT-101', address: 40001, datatype: 'FLOAT' },
        timestamp: new Date(Date.now() - 3 * 3600 * 1000)
      },
      {
        event_type: 'config_change',
        severity: 'info',
        source: 'api',
        message: 'Created alarm rule for tag: FT-101',
        details: { tag_id: 'FT-101', high_limit: 85.0, severity: 'CRITICAL' },
        timestamp: new Date(Date.now() - 2.5 * 3600 * 1000)
      },
      {
        event_type: 'user_action',
        severity: 'info',
        source: 'api',
        message: 'User dispatched configuration update command to gateway',
        details: { wifi_ssid: 'IOCL-secure', mqtt_broker: '192.168.96.78' },
        timestamp: new Date(Date.now() - 2 * 3600 * 1000)
      },
      {
        event_type: 'alarm',
        severity: 'critical',
        source: 'gateway',
        message: 'High flow alarm tripped on FT-101 (Value: 92.4, limit: 85.0)',
        details: { tagId: 'FT-101', type: 'ALARM', cleared: false },
        timestamp: new Date(Date.now() - 1.5 * 3600 * 1000)
      },
      {
        event_type: 'alarm',
        severity: 'info',
        source: 'gateway',
        message: 'High flow alarm cleared on FT-101 (Value: 81.2)',
        details: { tagId: 'FT-101', type: 'ALARM_CLEAR', cleared: true },
        timestamp: new Date(Date.now() - 1 * 3600 * 1000)
      },
      {
        event_type: 'mqtt_status',
        severity: 'critical',
        source: 'system',
        message: 'Gateway connection lost - marked OFFLINE due to inactivity',
        details: null,
        timestamp: new Date(Date.now() - 30 * 60 * 1000)
      }
    ];

    for (const evt of sampleEvents) {
      await pool.query(
        `INSERT INTO events (gateway_id, event_type, severity, source, message, details, timestamp)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [gwId, evt.event_type, evt.severity, evt.source, evt.message, evt.details ? JSON.stringify(evt.details) : null, evt.timestamp]
      );
    }
    console.log('📝 Sample event logs seeded successfully.');

    console.log('✅ SEEDING COMPLETED SUCCESSFULLY!');
  } catch (err) {
    console.error('❌ Seeding failed:', err);
  } finally {
    await pool.end();
  }
}

seed();