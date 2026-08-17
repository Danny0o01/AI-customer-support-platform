const { initTables } = require('./db');

async function run() {
  try {
    console.log('Initializing database tables...');
    await initTables();
    console.log('Tables initialized successfully.');
    process.exit(0);
  } catch (err) {
    console.error('Failed to initialize tables:', err.message || err);
    process.exit(1);
  }
}

run();
