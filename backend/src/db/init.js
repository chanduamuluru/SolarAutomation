// src/db/init.js

require('dotenv').config();
const { Client } = require('pg');
const fs = require('fs');
const path = require('path');

async function init() {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    console.error('❌ DATABASE_URL is not defined in .env');
    process.exit(1);
  }

  // Parse host, port, user, password from DATABASE_URL
  // e.g. postgres://postgres:postgres123@192.168.96.78:5432/esp32_gateway
  const match = dbUrl.match(/postgres:\/\/([^:]+):([^@]+)@([^:]+):(\d+)\/(.+)/);
  if (!match) {
    console.error('❌ Invalid DATABASE_URL format in .env');
    process.exit(1);
  }

  const [_, user, password, host, port, dbName] = match;

  // 1. Connect to default 'postgres' database to create the target database if not exists
  console.log(`🔌 Connecting to default 'postgres' database on ${host}:${port} to check/create '${dbName}'...`);
  const defaultClient = new Client({
    connectionString: `postgres://${user}:${password}@${host}:${port}/postgres`
  });

  try {
    await defaultClient.connect();
    
    // Check if the database already exists
    const checkDbResult = await defaultClient.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [dbName]
    );

    if (checkDbResult.rowCount === 0) {
      console.log(`🛠️ Database '${dbName}' does not exist. Creating it...`);
      // CREATE DATABASE cannot be executed in a transaction block, which is fine here
      await defaultClient.query(`CREATE DATABASE "${dbName}"`);
      console.log(`✅ Database '${dbName}' created successfully.`);
    } else {
      console.log(`ℹ️ Database '${dbName}' already exists.`);
    }
  } catch (err) {
    console.error('❌ Error checking/creating database:', err);
    await defaultClient.end();
    process.exit(1);
  } finally {
    try {
      await defaultClient.end();
    } catch (_) {}
  }

  // 2. Connect to the target 'esp32_gateway' database and run schema.sql
  console.log(`🔌 Connecting to '${dbName}' database to initialize schema...`);
  const client = new Client({
    connectionString: dbUrl
  });

  try {
    await client.connect();

    const schemaPath = path.join(__dirname, 'schema.sql');
    if (!fs.existsSync(schemaPath)) {
      console.error(`❌ Schema file not found at: ${schemaPath}`);
      process.exit(1);
    }

    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    console.log('⏳ Running schema.sql...');
    await client.query(schemaSql);
    console.log('✅ Database schema initialized successfully!');

  } catch (err) {
    console.error('❌ Error executing schema.sql:', err);
    process.exit(1);
  } finally {
    try {
      await client.end();
    } catch (_) {}
  }
}

init();
