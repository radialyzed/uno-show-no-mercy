// test_firebase_connection.js
// Run with: node test_firebase_connection.js
// Writes a test value to the database and reads it back, to confirm
// the connection and config are working end-to-end.

const { db } = require('./firebaseConfig');
const { ref, set, get } = require('firebase/database');

async function testConnection() {
  try {
    console.log('Writing test value...');
    await set(ref(db, 'connectionTest'), {
      message: 'Hello from Node!',
      timestamp: Date.now(),
    });
    console.log('Write succeeded.');

    console.log('Reading it back...');
    const snapshot = await get(ref(db, 'connectionTest'));
    if (snapshot.exists()) {
      console.log('Read succeeded. Data:', snapshot.val());
      console.log('');
      console.log('SUCCESS - Firebase connection is fully working.');
    } else {
      console.log('FAILED - no data found after write.');
    }
  } catch (err) {
    console.log('ERROR - connection or permissions issue:', err.message);
  }
  process.exit(0);
}

testConnection();