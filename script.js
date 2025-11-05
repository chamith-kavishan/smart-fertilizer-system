// ------------------- IMPORT FIREBASE HELPERS ------------------- 
// NOTE: readData is still imported but no longer used in the login function.
import { writeData, readData, updateData, onDataChange } from './firebase-config.js';

// ------------------- LOCAL USER DATA (FIXED) -------------------
// Hardcoded user credentials for local authentication
const LOCAL_USERS = {
    "admin": {
        "username": "admin",
        "password": "admin123", // Matches today.json
        "role": "admin"
    },
    "user": {
        "username": "user",
        "password": "user123", // Matches today.json
        "role": "user"
    }
};

// ------------------- LOGIN / LOGOUT ------------------- 
// --- PERSISTENT LOCAL STORAGE REPLACEMENT ---
const Storage = {
// ... (Storage object remains the same)
    set: (key, value) => {
        // Use localStorage for permanent persistence
        localStorage.setItem(key, JSON.stringify(value));
    },
    get: (key) => {
        let val = localStorage.getItem(key);
        return val ? JSON.parse(val) : null;
    },
    remove: (key) => {
        localStorage.removeItem(key);
    }
};

// ---------------- LOGIN FUNCTION (MODIFIED) ----------------
async function login() {
    const username = document.getElementById("username")?.value.trim();
    const password = document.getElementById("password")?.value.trim();
    if (!username || !password) { alert("Enter username and password"); return; }

    // --- LOCAL AUTHENTICATION CHECK ---
    const user = LOCAL_USERS[username];

    if (user && user.password === password) {
        Storage.set("loggedInUser", user);
        window.location.href = "dashboard.html";
    } else {
        alert("Invalid username or password");
    }
}

// ---------------- LOGOUT FUNCTION ----------------
function logout() {
// ... (logout function remains the same)
    Storage.remove("loggedInUser");
    if (simInterval) clearInterval(simInterval); 
    window.location.href = "login.html";
}
// ... (rest of script.js remains the same)

// ---------------- CHECK LOGIN FOR PROTECTED PAGES ----------------
function requireLogin() {
    const user = Storage.get("loggedInUser");
    if (!user && !window.location.href.includes("login.html")) {
        window.location.href = "login.html";
    }
}

// ---------------- UPDATE UI ----------------
function updateLoginUI() {
    const user = Storage.get("loggedInUser");
    const logoutDiv = document.getElementById("logoutDiv");
    const welcomeSpan = document.getElementById("welcomeUser");

    if (user) {
        if (logoutDiv) logoutDiv.style.display = "block";
        if (welcomeSpan) welcomeSpan.textContent = user.username;
    } else {
        if (logoutDiv) logoutDiv.style.display = "none";
        if (welcomeSpan) welcomeSpan.textContent = "";
    }
}

// ------------------- STAGE REQUIREMENTS (Web-defined) -------------------
const stages = [
    { name: "Seedling", startWeek: 0, endWeek: 3, N: [60,80], moisture: [60,70] },
    { name: "Vegetative", startWeek: 3, endWeek: 8, N: [100,150], moisture: [50,60] },
    { name: "Flowering", startWeek: 8, endWeek: 12, N: [80,120], moisture: [40,50] },
    { name: "Fruiting", startWeek: 12, endWeek: 20, N: [70,110], moisture: [45,55] }
];

let simInterval = null, nitrogen = 0, phosphorus = 0, potassium = 0, moisture = 0, initialized = false;
let currentStage = 'Seedling'; // Default stage for first run

// ------------------- TANK MANAGEMENT (LOCAL STORAGE PERSISTENCE) -------------------
const MAX_CAPACITY = 5000;

// Initialize `tankData` by checking Local Storage first.
let tankData = Storage.get("localTankData") || { fertilizer: 0, water: 0, history:[] }; 

function saveTankData(){
    // Only save the current state to the browser's Local Storage for persistence.
    Storage.set("localTankData", tankData);
}

function getDateTime(){ 
    const now = new Date(); 
    return { date: now.toLocaleDateString(), time: now.toLocaleTimeString() }; 
}

// ------------------- DASHBOARD STAGE DISPLAY -------------------

function updateStageDisplay(stage) {
    const stageEl = document.getElementById('currentPlantStage');
    if (stageEl) stageEl.textContent = stage;
}

// ------------------- FETCH LATEST STATE HELPER -------------------
/**
 * Reads data from a Firebase path and returns the latest entry 
 * based on the numeric key (timestamp).
 * @param {string} path - e.g., 'simulationSteps' or 'sensorHistory'
 * @returns {Promise<{timestamp: string, data: object}|null>}
 */
async function getLatestEntry(path) {
    const obj = await readData(path);
    if (!obj) return null;

    // Sort entries by timestamp key (ascending)
    const sortedEntries = Object.entries(obj).sort(([keyA], [keyB]) => keyA - keyB);
    
    // Return the latest entry's key (timestamp) and value (data)
    return sortedEntries.length > 0 ? { 
        timestamp: sortedEntries[sortedEntries.length - 1][0],
        data: sortedEntries[sortedEntries.length - 1][1]
    } : null;
}

// ------------------- SIMULATE STEP (CORE LOGIC) -------------------
/**
 * Triggers a manual simulation step (data load and UI update).
 */
async function simulateStep() {
    await initializeDashboard(); // Loads data and updates UI
    showLowTankPopup();
    
    // Check for post-tank stop button logic (if it exists)
    const stopBtn = document.getElementById('stopSimAfterTankBtn');
    if (stopBtn && stopBtn.disabled) {
        // Trigger the main stop/reset logic
        const startStopSimBtn = document.getElementById('startStopSimBtn');
        if (startStopSimBtn) startStopSimBtn.click();
    }
}

// ------------------- INITIALIZE DASHBOARD -------------------
async function initializeDashboard() {
    // 1. Fetch latest simulation data to get current state and timestamp
    const latestSimEntry = await getLatestEntry('simulationSteps'); 

    if (!latestSimEntry) {
        // FALLBACK: No data in DB, display '--' and informative message
        updateDashboardValues('--', '--', '--', '--');
        updateStageDisplay("No Data");
        const defTable = document.getElementById('defTable');
        if (defTable) defTable.innerHTML = '<tr><td colspan="3">No historical data available. Click Start Simulation to initialize data.</td></tr>';
        return;
    }
    
    const latestData = latestSimEntry.data;
    const latestTimestamp = latestSimEntry.timestamp; 

    // 2. Fetch all sensor history data and find the applied data matching the latest simulation timestamp
    const sensorHistoryObj = await readData('sensorHistory');
    const sensorHistory = sensorHistoryObj || {};
    
    // Get applied data using the matching timestamp
    const appliedData = sensorHistory[latestTimestamp] || { fertMl: 0, waterMl: 0 }; 

    // 3. Extract latest sensor readings
    nitrogen = latestData.nitrogen;
    moisture = latestData.moisture;
    phosphorus = latestData.phosphorus || 40; 
    potassium = latestData.potassium || 40;
    currentStage = latestData.stage || 'Seedling'; 
    
    // 4. DEFICIENCY IS CALCULATED HERE BY WEB LOGIC (Needed amounts)
    const { fertMl: neededFertMl, waterMl: neededWaterMl } = calcAmounts(currentStage, nitrogen, moisture);
    
    // 5. Update UI
    updateDashboardValues(nitrogen, phosphorus, potassium, moisture);
    updateStageDisplay(currentStage);
    
    // Display the success message and DEDUCT amounts from tank
    showAppliedMessage(appliedData); 
    
    // Update the deficiency table using the *needed* amounts
    updateDefTable(neededFertMl, neededWaterMl); 
    
    initialized = true; 
}

document.addEventListener('DOMContentLoaded', () => {
    updateLoginUI();
    requireLogin();

    // Attach login listener immediately
    const loginBtn = document.getElementById('loginBtn');
    if (loginBtn) loginBtn.addEventListener('click', login);

    const dateEl = document.getElementById('currentDate');
    if (dateEl) setInterval(() => dateEl.textContent = new Date().toLocaleString(), 1000);

    // --- LOGIC FOR MANUAL START/STOP BUTTON (#startStopSimBtn) ---
    const startStopSimBtn = document.getElementById('startStopSimBtn');

    if (startStopSimBtn) {
        // Initial state should be "Start Simulation"
        startStopSimBtn.textContent = 'Start Simulation';
        startStopSimBtn.classList.remove('stop');
        
        startStopSimBtn.addEventListener('click', () => {
            if (startStopSimBtn.textContent === 'Start Simulation') {
                // Run single simulation step
                simulateStep(); 

                // Change button to Stop
                startStopSimBtn.textContent = 'Stop Simulation';
                startStopSimBtn.classList.add('stop');
            } else {
                // Stop simulation -> reset everything
                updateDashboardValues('--', '--', '--', '--');
                updateStageDisplay("Simulation Stopped"); 
                
                const defTable = document.getElementById('defTable');
                if (defTable) defTable.innerHTML = '<tr><td colspan="3">Simulation stopped.</td></tr>';

                document.getElementById('appliedMsg').style.display = 'none';
                initialized = false;
                startStopSimBtn.textContent = 'Start Simulation';
                startStopSimBtn.classList.remove('stop');

                // Hide post-tank stop button if visible
                const stopBtnContainer = document.getElementById('postTankSimContainer');
                if (stopBtnContainer) stopBtnContainer.style.display = 'none';
            }
        });
    }

    // ---------------- PREDICTION ----------------
    if (document.getElementById('predictionTable')) {
        readData("historyData").then(historyObj => {
            predictFromData(historyObj);
        });
    }

    // ---------------- TANK BUTTONS ----------------
    if (document.getElementById('fertAddBtn')) document.getElementById('fertAddBtn').addEventListener('click', addFertilizer);
    if (document.getElementById('waterAddBtn')) document.getElementById('waterAddBtn').addEventListener('click', addWater);
    if (document.getElementById('resetFert')) document.getElementById('resetFert').addEventListener('click', resetFertilizer);
    if (document.getElementById('resetWater')) document.getElementById('resetWater').addEventListener('click', resetWater);

    // ---------------- LOGOUT ----------------
    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) logoutBtn.addEventListener('click', logout);

    // ---------------- HISTORY RESET BUTTONS ----------------
    const resetMonthBtn = document.getElementById('resetCurrentMonthBtn');
    resetMonthBtn?.addEventListener('click', () => {
        const monthInput = document.getElementById('historyMonth');
        if (!monthInput || !monthInput.value) { alert("Select a month first!"); return; }
        const selectedMonth = monthInput.value; 
        if (confirm(`Reset all history for ${selectedMonth}?`)) {
            // Note: This only resets the *local* tank history array
            tankData.history = tankData.history.filter(h => {
                const d = new Date(h.date);
                const yyyy = d.getFullYear();
                const mm = String(d.getMonth() + 1).padStart(2, '0');
                return `${yyyy}-${mm}` !== selectedMonth;
            });
            saveTankData();
            updateTankDisplay();
            alert("Current month history reset.");
        }
    });

    // Filter history by month when selecting from calendar
    document.getElementById('historyMonth')?.addEventListener('change', filterHistoryByMonth);
    
    // Initialize tank display with local state on tank page load
    if (window.location.href.includes("tank.html")) {
        updateTankDisplay();
    }
    
    // Stop Simulation button after tank update logic
    const stopBtn = document.getElementById('stopSimAfterTankBtn');
    if (stopBtn && !stopBtn.dataset.bound) {
        stopBtn.dataset.bound = 'true';
        stopBtn.addEventListener('click', () => {
             // Treat this button as triggering a hard stop/reset of the main view
             const startStopSimBtn = document.getElementById('startStopSimBtn');
             if (startStopSimBtn) startStopSimBtn.click(); // Programmatically click the main stop button
        });
    }
});

// ------------------- LOW TANK POPUP -------------------
function showLowTankPopup() {
    const lowFert = tankData.fertilizer < 0.3 * MAX_CAPACITY;
    const lowWater = tankData.water < 0.3 * MAX_CAPACITY;

    if (document.getElementById('tankWarningOverlay')) return; 

    if (lowFert || lowWater) {
        const overlay = document.createElement('div');
        overlay.id = 'tankWarningOverlay';
        Object.assign(overlay.style, {
            position: 'fixed', top: 0, left: 0, width: '100%', height: '100%',
            backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center',
            justifyContent: 'center', zIndex: 1000
        });

        const popup = document.createElement('div');
        Object.assign(popup.style, {
            backgroundColor:'#fff', padding:'20px 30px', borderRadius:'10px',
            textAlign:'center', boxShadow:'0 4px 10px rgba(0,0,0,0.3)'
        });
        popup.innerHTML = `
            <h3>⚠ Low Tank Alert</h3>
            <p>${lowFert ? 'Fertilizer is low.<br>' : ''}${lowWater ? 'Water is low.<br>' : ''}</p>
            <button id="goTankBtn" style="margin-right:10px;padding:8px 12px;">Go to Tank</button>
            <button id="stayBtn" style="padding:8px 12px;">Stay on Dashboard</button>
        `;
        overlay.appendChild(popup);
        document.body.appendChild(overlay);

        document.getElementById('goTankBtn').addEventListener('click', () => window.location.href = 'tank.html');
        document.getElementById('stayBtn').addEventListener('click', () => overlay.remove());
    }
}

// ------------------- HELPER FUNCTIONS -------------------

function showAppliedMessage(applied){
    const msgDiv = document.getElementById('appliedMsg');
    if(!msgDiv) return;

    // Check if any amount was actually applied
    if (applied.fertMl > 0 || applied.waterMl > 0) {
        const messages = [];
        if(applied.fertMl > 0) messages.push(`Fertilizer: ${applied.fertMl} ml`);
        if(applied.waterMl > 0) messages.push(`Water: ${applied.waterMl} ml`);

        msgDiv.textContent = `✅ Last Applied: ${messages.join(' | ')}`;
        msgDiv.style.display = 'block';

        if (typeof tankData !== 'undefined') {
            // Deduct applied amounts from tankData
            if (applied.fertMl > 0) tankData.fertilizer = Math.max(0, tankData.fertilizer - applied.fertMl);
            if (applied.waterMl > 0) tankData.water = Math.max(0, tankData.water - applied.waterMl);
            
            // Log the usage
            logTankChange(applied.fertMl, applied.waterMl, "deficiency"); 
            saveTankData();
            
            // Update the Tank UI
            updateTankDisplay(); 
        }

        setTimeout(() => { msgDiv.style.display = 'none'; }, 3000);
    } else {
         msgDiv.style.display = 'none';
    }
}

function varyValue(value, percent){ 
    const variation = value * percent;
    return Math.round(Math.random()*(value + variation - (value - variation)) + (value - variation));
}

// *** THIS FUNCTION CALCULATES DEFICIENCY AND RECOMMENDED AMOUNTS ENTIRELY ON THE WEB ***
function calcAmounts(stageName, currentN, currentMoisture){
    const stage = stages.find(s => s.name.toLowerCase() === stageName.toLowerCase());
    if (!stage) return { fertMl: 0, waterMl: 0 };
    let fertMl = 0, waterMl = 0;
    // Calculation: Deficiency * Scaling Factor (10 for N)
    if(currentN < stage.N[0]) fertMl = Math.round((stage.N[0] - currentN) * 10);
    // Calculation: Deficiency * Scaling Factor (5 for Moisture)
    if(currentMoisture < stage.moisture[0]) waterMl = Math.round((stage.moisture[0] - currentMoisture) * 5);
    return { fertMl, waterMl };
}

function updateDashboardValues(N,P,K,M){
    const elN = document.getElementById('nitrogen');
    const elP = document.getElementById('phosphorus');
    const elK = document.getElementById('potassium');
    const elM = document.getElementById('moisture');
    if(elN) elN.textContent = N;
    if(elP) elP.textContent = P;
    if(elK) elK.textContent = K;
    if(elM) elM.textContent = M;
}

function updateDefTable(fertMl, waterMl){
    const tbody = document.getElementById('defTable'); 
    if(!tbody) return;
    tbody.innerHTML = '';
    if(fertMl > 0) tbody.innerHTML += `<tr><td>Low Nitrogen</td><td>Add Fertilizer</td><td>${fertMl} ml</td></tr>`;
    if (waterMl > 0) tbody.innerHTML += `<tr><td>Low Moisture</td><td>Add Water</td><td>${waterMl} ml</td></tr>`;
    if(fertMl === 0 && waterMl === 0) tbody.innerHTML = `<tr><td colspan="3">✅ No additional fertilizer or water needed.</td></tr>`;
}

// ------------------- 30-DAY PREDICTION (FIXED DECAY) -------------------

function predictFromData(historyObj) {
    let history = historyObj ? Object.values(historyObj) : [];
    
    const tbody = document.getElementById('predictionTable')?.querySelector('tbody');
    if (!tbody) return;

    if (history.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7">No simulation data available.</td></tr>';
        return;
    }

    const sortedHistory = history
        .filter(h => h && h.date) 
        .sort((a, b) => {
            const dateA = new Date(a.date + ' ' + (a.time || '00:00'));
            const dateB = new Date(b.date + ' ' + (b.time || '00:00'));
            if (isNaN(dateA)) return isNaN(dateB) ? 0 : 1;
            if (isNaN(dateB)) return -1;
            return dateA - dateB; 
        });

    if (sortedHistory.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7">No valid simulation data found for prediction.</td></tr>';
        return;
    }

    const latest = sortedHistory[sortedHistory.length - 1]; 
    const currentStageName = latest.stage;
    const stageStartEntry = sortedHistory.find(h => h.stage === currentStageName);
    
    const stageStartDate = stageStartEntry ? new Date(stageStartEntry.date) : new Date(latest.date);

    const startDate = new Date(); 
    startDate.setHours(0, 0, 0, 0); 
    stageStartDate.setHours(0, 0, 0, 0);

    const predictions = [];
    const fertData = [], waterData = [], labels = [];
    
    // Calculate days elapsed between stage start date and TODAY (Nov 4)
    // Adding 1 ensures the start day is Day 1.
    let baseDayInStage = Math.floor((startDate.getTime() - stageStartDate.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    
    let stageIndex = stages.findIndex(s => s.name.toLowerCase() === currentStageName.toLowerCase());
    if (stageIndex === -1) stageIndex = 0; 

    let currentN = latest.nitrogen;
    let currentMoisture = latest.moisture;

    // --- Fixed Decay Rates (NON-RANDOM) ---
    const dailyNitrogenDecay = 2; 
    const dailyMoistureDecay = 1; 

    for (let i = 0; i < 30; i++) {
        const stage = stages[stageIndex];
        
        let dayInStage = baseDayInStage + i;
        
        if (dayInStage > (stage.endWeek - stage.startWeek) * 7) {
             const daysOver = dayInStage - (stage.endWeek - stage.startWeek) * 7;
             stageIndex = Math.min(stageIndex + 1, stages.length - 1);
             dayInStage = daysOver;
        }

        const N_pred = currentN;
        const Moisture_pred = currentMoisture;
        
        // Deficiency calculated on the web for prediction:
        let fertMl = 0, waterMl = 0;
        if (N_pred < stage.N[0]) fertMl = Math.round((stage.N[0] - N_pred) * 10);
        if (Moisture_pred < stage.moisture[0]) waterMl = Math.round((stage.moisture[0] - Moisture_pred) * 5);

        const date = new Date();
        date.setDate(startDate.getDate() + i); 
        const dateStr = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

        predictions.push({ date: dateStr, stage: stages[stageIndex].name, dayInStage, N: N_pred, moisture: Moisture_pred, fertMl, waterMl });
        labels.push(dateStr);
        fertData.push(fertMl);
        waterData.push(waterMl);

        // Apply FIXED decay for the *next* day
        currentN = Math.max(0, currentN - dailyNitrogenDecay);
        currentMoisture = Math.max(0, currentMoisture - dailyMoistureDecay);
    }

    tbody.innerHTML = predictions.map(p => `
        <tr>
            <td>${p.date}</td>
            <td>${p.stage}</td>
            <td>${p.dayInStage}</td>
            <td>${p.N}</td>
            <td>${p.moisture}</td>
            <td>${p.fertMl}</td>
            <td>${p.waterMl}</td>
        </tr>
    `).join('');

    const ctx = document.getElementById('predictionChart')?.getContext('2d');
    if (ctx) {
        // ✅ FIX: Initialize Chart.js graph
        if (window.predChartInstance) window.predChartInstance.destroy();
        window.predChartInstance = new Chart(ctx, {
            type: 'line',
            data: { 
                labels: labels, 
                datasets: [
                    { 
                        label: 'Fertilizer Needed (ml)', 
                        data: fertData, 
                        borderColor: '#2ea04f', // Green
                        backgroundColor: 'rgba(46, 160, 79, 0.2)',
                        fill: false, 
                        tension: 0.2 
                    },
                    { 
                        label: 'Water Needed (ml)', 
                        data: waterData, 
                        borderColor: '#007bff', // Blue
                        backgroundColor: 'rgba(0, 123, 255, 0.2)',
                        fill: false, 
                        tension: 0.2 
                    }
                ]
            },
            options: { 
                responsive: true, 
                maintainAspectRatio: false,
                plugins: { 
                    legend: { position: 'top' } 
                },
                scales: { 
                    x: { title: { display: true, text: 'Date' } }, 
                    y: { title: { display: true, text: 'Amount (ml)' }, beginAtZero: true } 
                }
            }
        });
    }
}
// ------------------- TANK FUNCTIONS -------------------
function updateTankDisplay(){
    const fertBar = document.getElementById("fertBar");
    const waterBar = document.getElementById("waterBar");
    const fertAmount = document.getElementById("fertAmount");
    const waterAmount = document.getElementById("waterAmount");

    const fertPercent = (tankData.fertilizer/MAX_CAPACITY)*100;
    const waterPercent = (tankData.water/MAX_CAPACITY)*100;

    if(fertBar) { fertBar.style.width = fertPercent + "%"; fertBar.style.backgroundColor = fertPercent>75?"#2ea04f":fertPercent>40?"#a0cf4f":"#ff9800"; }
    if(waterBar) { waterBar.style.width = waterPercent + "%"; waterBar.style.backgroundColor = waterPercent>75?"#2ea04f":waterPercent>40?"#a0cf4f":"#ff9800"; }
    if(fertAmount) fertAmount.textContent = `${tankData.fertilizer} ml`;
    if(waterAmount) waterAmount.textContent = `${tankData.water} ml`;

    updateHistoryTable();
    
    // Hide Stop Simulation button after tank update (since the container was removed from HTML)
    const stopBtnContainer = document.getElementById('postTankSimContainer');
    if (stopBtnContainer) stopBtnContainer.style.display = 'none';
}

function updateHistoryTable(filteredHistory){
    const tbody = document.getElementById("tankHistory");
    if(!tbody) return;
    tbody.innerHTML = "";

    const historyToShow = filteredHistory || tankData.history;
    if(historyToShow.length === 0){
        tbody.innerHTML = `<tr><td colspan="8">No entries yet.</td></tr>`;
        return;
    }

    historyToShow.forEach(entry => {
        // Log tank change arguments fixed:
        const isDeficiency = entry.note === "deficiency";
        const fertAdded = isDeficiency ? 0 : (entry.fertilizerAdded || 0);
        const waterAdded = isDeficiency ? 0 : (entry.waterAdded || 0);
        const fertApplied = isDeficiency ? (entry.fertilizerAdded || 0) : 0;
        const waterApplied = isDeficiency ? (entry.waterAdded || 0) : 0;

        tbody.innerHTML += `<tr>
            <td>${entry.date}</td>
            <td>${entry.time}</td>
            <td>${fertAdded} ml</td>
            <td>${waterAdded} ml</td>
            <td>${fertApplied} ml</td>
            <td>${waterApplied} ml</td>
            <td>${entry.fertilizerRemaining} ml</td>
            <td>${entry.waterRemaining} ml</td>
        </tr>`;
    });
}

function logTankChange(fertilizerAdded, waterAdded, note=""){
    const { date, time } = getDateTime();
    tankData.history.unshift({ date, time, fertilizerAdded, waterAdded, fertilizerRemaining: tankData.fertilizer, waterRemaining: tankData.water, note });
    saveTankData(); 
}

function addFertilizer(){
    const input = document.getElementById("fertAdd");
    if(!input) return;
    let value = parseInt(input.value); 
    if(isNaN(value) || value <= 0){ alert("Enter a valid amount"); return; }

    const available = MAX_CAPACITY - tankData.fertilizer;
    if(available <= 0){ alert("Fertilizer tank is full!"); return; }

    if(value > available){
        alert(`Cannot add ${value} ml. Only ${available} ml can be added to the fertilizer tank.`);
        return; 
    }

    tankData.fertilizer += value;
    logTankChange(value,0,"Added fertilizer"); 
    input.value = "";
    updateTankDisplay();
    // Add success message for manual refill
    alert(`Successfully added ${value} ml fertilizer!`); 
}

function addWater(){
    const input = document.getElementById("waterAdd");
    if(!input) return;
    let value = parseInt(input.value); 
    if(isNaN(value) || value <= 0){ alert("Enter a valid amount"); return; }

    const available = MAX_CAPACITY - tankData.water;
    if(available <= 0){ alert("Water tank is full!"); return; }

    if(value > available){
        alert(`Cannot add ${value} ml. Only ${available} ml can be added to the water tank.`);
        return; 
    }

    tankData.water += value;
    logTankChange(0,value,"Added water");
    input.value = "";
    updateTankDisplay();
    // Add success message for manual refill
    alert(`Successfully added ${value} ml water!`);
}

function resetFertilizer(){ 
    tankData.fertilizer=0; 
    logTankChange(0,0,"Reset fertilizer"); 
    updateTankDisplay(); 
}
function resetWater(){ 
    tankData.water=0; 
    logTankChange(0,0,"Reset water"); 
    updateTankDisplay(); 
}

function filterHistoryByMonth(){
    const monthInput = document.getElementById('historyMonth');
    if(!monthInput || !monthInput.value){ updateHistoryTable(); return; }
    const selectedMonth = monthInput.value; 
    const filtered = tankData.history.filter(h => {
        const d = new Date(h.date);
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth()+1).padStart(2,'0');
        return `${yyyy}-${mm}`===selectedMonth;
    });
    updateHistoryTable(filtered);
}