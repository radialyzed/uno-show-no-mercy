// firebaseConfig.js (browser version)
import { initializeApp } from 'firebase/app';
import { getDatabase } from 'firebase/database';

const firebaseConfig = {
  apiKey: "AIzaSyAzTJ0ZcxfB6QO84wm2zotBzp6gc-XJRJk",
  authDomain: "uno-no-mercy-4730a.firebaseapp.com",
  databaseURL: "https://uno-no-mercy-4730a-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "uno-no-mercy-4730a",
  storageBucket: "uno-no-mercy-4730a.firebasestorage.app",
  messagingSenderId: "776629747754",
  appId: "1:776629747754:web:2f66dd96085aff32d34353"
};

export const app = initializeApp(firebaseConfig);
export const db = getDatabase(app);
