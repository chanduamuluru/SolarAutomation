require('dotenv').config();
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function inspect() {
  // 1. All tables present
  const tables = await pool.query(`
    SELECT table_name FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name
  `);
  console.log('\n=== TABLES IN DATABASE ===');
  tables.rows.forEach(r => console.log(' •', r.table_name));

  // 2. Expected tables from schema.sql
  const expected = [
    'gateways', 'rtus', 'tags', 'telemetry', 'alarms', 'alarm_rules',
    'system_config', 'historical_config', 'mqtt_config', 'network_config',
    'firmware_updates', 'events', 'system_health', 'users'
  ];

  const presentNames = tables.rows.map(r => r.table_name);
  const missing = expected.filter(t => !presentNames.includes(t));
  if (missing.length > 0) {
    console.log('\n❌ MISSING TABLES:', missing.join(', '));
  } else {
    console.log('\n✅ All expected tables are present.');
  }

  // 3. Column details per table
  console.log('\n=== COLUMN AUDIT ===');
  for (const tbl of expected) {
    const cols = await pool.query(`
      SELECT column_name, data_type, column_default, is_nullable
      FROM information_schema.columns
      WHERE table_schema='public' AND table_name=$1
      ORDER BY ordinal_position
    `, [tbl]);

    if (cols.rowCount === 0) {
      console.log(`\n  ❌ TABLE MISSING: ${tbl}`);
    } else {
      console.log(`\n  ✅ ${tbl} (${cols.rowCount} columns):`);
      cols.rows.forEach(c =>
        console.log(`     - ${c.column_name.padEnd(25)} [${c.data_type}]  nullable=${c.is_nullable}`)
      );
    }
  }

  // 4. Check key constraints
  console.log('\n=== CONSTRAINTS ===');
  const constraints = await pool.query(`
    SELECT tc.table_name, tc.constraint_name, tc.constraint_type
    FROM information_schema.table_constraints tc
    WHERE tc.table_schema = 'public'
    ORDER BY tc.table_name, tc.constraint_type
  `);
  constraints.rows.forEach(c =>
    console.log(` ${c.constraint_type.padEnd(12)} on ${c.table_name}: ${c.constraint_name}`)
  );

  // 5. Check indexes
  console.log('\n=== INDEXES ===');
  const indexes = await pool.query(`
    SELECT indexname, tablename FROM pg_indexes
    WHERE schemaname = 'public'
    ORDER BY tablename, indexname
  `);
  indexes.rows.forEach(i => console.log(` • ${i.tablename}: ${i.indexname}`));

  await pool.end();
  console.log('\n=== AUDIT COMPLETE ===\n');
}

inspect().catch(e => { console.error('Error:', e.message); pool.end(); });
