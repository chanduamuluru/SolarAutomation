-- schema.sql for ESP32 gateway system

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Gateways table
CREATE TABLE IF NOT EXISTS gateways (
    id SERIAL PRIMARY KEY,
    gateway_id TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    location TEXT,
    status TEXT DEFAULT 'offline',
    last_seen TIMESTAMP
);

-- RTU devices
CREATE TABLE IF NOT EXISTS rtus (
    id SERIAL PRIMARY KEY,
    gateway_id TEXT NOT NULL REFERENCES gateways(gateway_id) ON DELETE CASCADE,
    slave_id INT NOT NULL,
    name TEXT,
    protocol TEXT DEFAULT 'RTU',
    ip_address TEXT DEFAULT NULL,
    port INT DEFAULT 502,
    address TEXT DEFAULT NULL,
    description TEXT DEFAULT NULL,
    UNIQUE (gateway_id, slave_id)
);

-- Tags (dynamic configuration)
CREATE TABLE IF NOT EXISTS tags (
    id SERIAL PRIMARY KEY,
    gateway_id TEXT NOT NULL REFERENCES gateways(gateway_id) ON DELETE CASCADE,
    slave_id INT NOT NULL,
    tag_id TEXT NOT NULL,
    tag_name TEXT NOT NULL,
    address INT NOT NULL,
    datatype TEXT NOT NULL,
    scan_rate INT NOT NULL,
    unit TEXT,
    UNIQUE (gateway_id, tag_id)
);

-- Telemetry records
CREATE TABLE IF NOT EXISTS telemetry (
    id SERIAL PRIMARY KEY,
    timestamp TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    gateway_id TEXT NOT NULL,
    tag_id TEXT NOT NULL,
    value NUMERIC NOT NULL
);

-- Alarms
CREATE TABLE IF NOT EXISTS alarms (
    id SERIAL PRIMARY KEY,
    timestamp TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    gateway_id TEXT NOT NULL,
    tag_id TEXT NOT NULL,
    severity TEXT NOT NULL,
    message TEXT NOT NULL
);

-- Indexes for fast queries
CREATE INDEX IF NOT EXISTS idx_telemetry_gateway_tag ON telemetry(gateway_id, tag_id);
CREATE INDEX IF NOT EXISTS idx_alarms_gateway_tag ON alarms(gateway_id, tag_id);

-- Migration for Modbus TCP fields on rtus table
ALTER TABLE rtus ADD COLUMN IF NOT EXISTS protocol TEXT DEFAULT 'RTU';
ALTER TABLE rtus ADD COLUMN IF NOT EXISTS ip_address TEXT DEFAULT NULL;
ALTER TABLE rtus ADD COLUMN IF NOT EXISTS port INT DEFAULT 502;
ALTER TABLE rtus ADD COLUMN IF NOT EXISTS address TEXT DEFAULT NULL;
ALTER TABLE rtus ADD COLUMN IF NOT EXISTS description TEXT DEFAULT NULL;

-- Migration for Wifi/MQTT settings on gateways table
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS wifi_ssid TEXT DEFAULT NULL;
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS wifi_password TEXT DEFAULT NULL;
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS mqtt_broker TEXT DEFAULT NULL;
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS mqtt_port INT DEFAULT NULL;
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS mqtt_username TEXT DEFAULT NULL;
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS mqtt_password TEXT DEFAULT NULL;

-- Migration to drop foreign key constraints from telemetry and alarms tables
ALTER TABLE telemetry DROP CONSTRAINT IF EXISTS telemetry_gateway_id_fkey;
ALTER TABLE alarms DROP CONSTRAINT IF EXISTS alarms_gateway_id_fkey;

-- Migration for ON UPDATE CASCADE on rtus and tags
ALTER TABLE rtus DROP CONSTRAINT IF EXISTS rtus_gateway_id_fkey;
ALTER TABLE rtus ADD CONSTRAINT rtus_gateway_id_fkey FOREIGN KEY (gateway_id) REFERENCES gateways(gateway_id) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE tags DROP CONSTRAINT IF EXISTS tags_gateway_id_fkey;
ALTER TABLE tags ADD CONSTRAINT tags_gateway_id_fkey FOREIGN KEY (gateway_id) REFERENCES gateways(gateway_id) ON DELETE CASCADE ON UPDATE CASCADE;

-- Migration for ON UPDATE CASCADE on other configuration and reference tables
ALTER TABLE system_config DROP CONSTRAINT IF EXISTS system_config_gateway_id_fkey;
ALTER TABLE system_config ADD CONSTRAINT system_config_gateway_id_fkey FOREIGN KEY (gateway_id) REFERENCES gateways(gateway_id) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE historical_config DROP CONSTRAINT IF EXISTS historical_config_gateway_id_fkey;
ALTER TABLE historical_config ADD CONSTRAINT historical_config_gateway_id_fkey FOREIGN KEY (gateway_id) REFERENCES gateways(gateway_id) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE mqtt_config DROP CONSTRAINT IF EXISTS mqtt_config_gateway_id_fkey;
ALTER TABLE mqtt_config ADD CONSTRAINT mqtt_config_gateway_id_fkey FOREIGN KEY (gateway_id) REFERENCES gateways(gateway_id) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE network_config DROP CONSTRAINT IF EXISTS network_config_gateway_id_fkey;
ALTER TABLE network_config ADD CONSTRAINT network_config_gateway_id_fkey FOREIGN KEY (gateway_id) REFERENCES gateways(gateway_id) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE alarm_rules DROP CONSTRAINT IF EXISTS alarm_rules_gateway_id_fkey;
ALTER TABLE alarm_rules ADD CONSTRAINT alarm_rules_gateway_id_fkey FOREIGN KEY (gateway_id) REFERENCES gateways(gateway_id) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE firmware_updates DROP CONSTRAINT IF EXISTS firmware_updates_gateway_id_fkey;
ALTER TABLE firmware_updates ADD CONSTRAINT firmware_updates_gateway_id_fkey FOREIGN KEY (gateway_id) REFERENCES gateways(gateway_id) ON DELETE CASCADE ON UPDATE CASCADE;

-- 1. Users Table (Role-Based Access Control)
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'engineer', 'operator', 'viewer')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. Extended RTUs (Devices) Table
ALTER TABLE rtus ADD COLUMN IF NOT EXISTS enabled BOOLEAN DEFAULT TRUE;
ALTER TABLE rtus ADD COLUMN IF NOT EXISTS polling_interval INT DEFAULT 1000; -- ms

-- 3. Extended Tags Table
ALTER TABLE tags ADD COLUMN IF NOT EXISTS scaling_factor NUMERIC DEFAULT 1.0;
ALTER TABLE tags ADD COLUMN IF NOT EXISTS permission TEXT DEFAULT 'RW' CHECK (permission IN ('RO', 'WO', 'RW'));
ALTER TABLE tags ADD COLUMN IF NOT EXISTS polling_group TEXT DEFAULT 'default';

-- 4. Alarm Rules Table
CREATE TABLE IF NOT EXISTS alarm_rules (
    id SERIAL PRIMARY KEY,
    gateway_id TEXT NOT NULL REFERENCES gateways(gateway_id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL,
    high_limit NUMERIC,
    low_limit NUMERIC,
    deadband NUMERIC DEFAULT 0.0,
    severity TEXT NOT NULL CHECK (severity IN ('INFO', 'WARNING', 'CRITICAL')),
    enabled BOOLEAN DEFAULT TRUE,
    notification_topic TEXT,
    UNIQUE (gateway_id, tag_id)
);

-- 5. System Config (Heartbeat & Health Parameters)
CREATE TABLE IF NOT EXISTS system_config (
    id SERIAL PRIMARY KEY,
    gateway_id TEXT UNIQUE NOT NULL REFERENCES gateways(gateway_id) ON DELETE CASCADE,
    heartbeat_interval INT DEFAULT 5000, -- ms
    offline_timeout INT DEFAULT 45000,   -- ms
    retry_count INT DEFAULT 3,
    communication_timeout INT DEFAULT 2000 -- ms
);

-- 6. Historical Configuration
CREATE TABLE IF NOT EXISTS historical_config (
    id SERIAL PRIMARY KEY,
    gateway_id TEXT UNIQUE NOT NULL REFERENCES gateways(gateway_id) ON DELETE CASCADE,
    sampling_interval INT DEFAULT 5000, -- ms
    retention_period_days INT DEFAULT 30,
    storage_settings JSONB DEFAULT '{}'::jsonb
);

-- 7. Detailed MQTT Configurations
CREATE TABLE IF NOT EXISTS mqtt_config (
    id SERIAL PRIMARY KEY,
    gateway_id TEXT UNIQUE NOT NULL REFERENCES gateways(gateway_id) ON DELETE CASCADE,
    broker_address TEXT NOT NULL,
    port INT DEFAULT 1883,
    username TEXT,
    password TEXT,
    client_id TEXT,
    pub_topic_base TEXT DEFAULT 'pts/data',
    sub_topic_base TEXT DEFAULT 'pts/command',
    qos INT DEFAULT 1,
    retain_flag BOOLEAN DEFAULT FALSE
);

-- 8. Detailed Network Configurations
CREATE TABLE IF NOT EXISTS network_config (
    id SERIAL PRIMARY KEY,
    gateway_id TEXT UNIQUE NOT NULL REFERENCES gateways(gateway_id) ON DELETE CASCADE,
    ip_mode TEXT DEFAULT 'DHCP' CHECK (ip_mode IN ('DHCP', 'STATIC')),
    static_ip TEXT,
    subnet_mask TEXT,
    gateway_ip TEXT,
    dns_server TEXT,
    hostname TEXT,
    ntp_server TEXT DEFAULT 'pool.ntp.org'
);

-- 9. Firmware Updates & Rollbacks
CREATE TABLE IF NOT EXISTS firmware_updates (
    id SERIAL PRIMARY KEY,
    gateway_id TEXT NOT NULL REFERENCES gateways(gateway_id) ON DELETE CASCADE,
    version TEXT NOT NULL,
    file_path TEXT NOT NULL,
    status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'success', 'failed')),
    rollback_available BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 10. System Event Log
CREATE TABLE IF NOT EXISTS events (
    id SERIAL PRIMARY KEY,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    gateway_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    severity TEXT DEFAULT 'info',
    source TEXT,
    message TEXT NOT NULL,
    details JSONB
);

-- 11. System Health Snapshots (from heartbeat)
CREATE TABLE IF NOT EXISTS system_health (
    id SERIAL PRIMARY KEY,
    gateway_id TEXT NOT NULL,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    cpu_usage NUMERIC,
    free_heap BIGINT,
    wifi_rssi INT,
    uptime_s BIGINT,
    msg_rate NUMERIC,
    temperature NUMERIC,
    status TEXT DEFAULT 'online'
);
CREATE INDEX IF NOT EXISTS idx_system_health_gateway ON system_health(gateway_id, timestamp DESC);

-- Migration: Add missing firmware_updates columns
ALTER TABLE firmware_updates ADD COLUMN IF NOT EXISTS filename TEXT;
ALTER TABLE firmware_updates ADD COLUMN IF NOT EXISTS applied_at TIMESTAMP;
-- Relax firmware status constraint to allow more states
ALTER TABLE firmware_updates DROP CONSTRAINT IF EXISTS firmware_updates_status_check;
ALTER TABLE firmware_updates ADD CONSTRAINT firmware_updates_status_check
    CHECK (status IN ('pending', 'sent', 'applied', 'failed', 'in_progress', 'success', 'cancelled'));

-- Migration: Add missing users columns
ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login TIMESTAMP;
-- Allow 'operator' role alongside existing roles
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
    CHECK (role IN ('admin', 'engineer', 'operator', 'viewer'));

-- Migration: Add ip_address and firmware_version to gateways
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS ip_address TEXT;
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS firmware_version TEXT;

-- Migration: Add acknowledged column to events
ALTER TABLE events ADD COLUMN IF NOT EXISTS acknowledged BOOLEAN DEFAULT FALSE;

-- Migration: Add reg_count to tags and change telemetry.value to TEXT to support string readings
ALTER TABLE tags ADD COLUMN IF NOT EXISTS reg_count INT DEFAULT 1;
ALTER TABLE telemetry ALTER COLUMN value TYPE TEXT;

