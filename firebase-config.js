// firebase-config.js
// ----------------- Firebase Initialization -----------------
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.5.0/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/12.5.0/firebase-analytics.js";
import { getDatabase, ref, set, get, onValue, update, remove } from "https://www.gstatic.com/firebasejs/12.5.0/firebase-database.js";

// Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyCBLXdGNQSg_aGy7EOyWvKocTnXswg-ZLM",
  authDomain: "research-ba2cb.firebaseapp.com",
  databaseURL: "https://research-ba2cb-default-rtdb.firebaseio.com",
  projectId: "research-ba2cb",
  storageBucket: "research-ba2cb.firebasestorage.app",
  messagingSenderId: "759209363021",
  appId: "1:759209363021:web:9832c3abe79d5b20d6be04",
  measurementId: "G-1L1ERSTK33"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);
const db = getDatabase(app);

// ----------------- Firebase Helper Functions -----------------

/**
 * Save data at a given path
 * @param {string} path - e.g., "historyData" or "sensorHistory"
 * @param {object} data 
 */
function writeData(path, data) {
  return set(ref(db, path), data);
}

/**
 * Update data at a given path
 * @param {string} path 
 * @param {object} data 
 */
function updateData(path, data) {
  return update(ref(db, path), data);
}

/**
 * Remove data at a given path
 * @param {string} path 
 */
function removeData(path) {
  return remove(ref(db, path));
}

/**
 * Read data once from a path
 * @param {string} path 
 * @returns {Promise<any>}
 */
function readData(path) {
  return get(ref(db, path)).then(snapshot => snapshot.exists() ? snapshot.val() : null);
}

/**
 * Listen to realtime updates at a path
 * @param {string} path 
 * @param {function} callback 
 */
function onDataChange(path, callback) {
  const dataRef = ref(db, path);
  return onValue(dataRef, snapshot => {
    callback(snapshot.exists() ? snapshot.val() : null);
  });
}

// Export everything
export { db, writeData, readData, updateData, removeData, onDataChange };
