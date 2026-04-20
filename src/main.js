// NthRep - KINETIC STRENGTH ENGINE
import './index.css';
import { 
  saveWorkout, getWorkoutHistory, saveTemplates, getTemplates, 
  signIn, signUp, signOutUser, onAuthChange, deleteWorkout,
  updateWorkout, flushSyncQueue
} from './firebase.js';

// System State
const state = {
  user: null,
  activeView: 'auth',
  history: [],
  templates: [],
  onboardingStep: 1,
  tempTemplates: [],
  activeSession: null, // Persistent workout state
  syncQueueCount: 0,
  
  // Timer State
  timer: { seconds: 180, isActive: false, interval: null, defaultTime: 180 },
  
  // Audio context for MediaSession
  audio: new Audio('https://github.com/anars/blank-audio/raw/master/10-seconds-of-silence.mp3')
};

state.audio.loop = true;
window.state = state; // EXPOSE FOR INLINE HANDLERS

// Initialize
function init() {
  setupConnectivityMonitoring();
  setupMediaSession();

  onAuthChange(async (user) => {
    state.user = user;
    if (user) {
      console.log("Logged in as:", user.email);
      const [history, templates] = await Promise.all([
        getWorkoutHistory(user.uid),
        getTemplates(user.uid)
      ]);
      state.history = history || [];
      state.templates = templates || [];
      
      const saved = localStorage.getItem(`nthrep_session_${user.uid}`);
      if (saved) {
        state.activeSessionData = JSON.parse(saved);
        showResumeDialog();
      } else {
        if (state.templates.length === 0 && !localStorage.getItem('nthrep_onboarding_skipped')) {
          showOnboarding();
        }
        state.activeView = 'dashboard';
        render();
      }
    } else {
      state.activeView = 'auth';
      render();
    }
  });
}

// Timer Logic
function startRestTimer(initialSeconds = null) {
  if (state.timer.interval) clearInterval(state.timer.interval);
  state.timer.seconds = initialSeconds !== null ? initialSeconds : state.timer.defaultTime;
  state.timer.isActive = true;
  state.timer.interval = setInterval(() => {
    state.timer.seconds--;
    if (state.timer.seconds <= 0) stopRestTimer(true);
    updateTimerUI();
  }, 1000);
  renderTimerHUD();
}

function stopRestTimer(isFinished = false) {
  clearInterval(state.timer.interval);
  state.timer.isActive = false;
  state.timer.interval = null;
  if (isFinished) {
    document.body.classList.add('timer-finished-pulse');
    setTimeout(() => document.body.classList.remove('timer-finished-pulse'), 3000);
  }
  const hud = document.getElementById('timer-hud');
  if (hud) hud.remove();
}

function updateTimerUI() {
  const el = document.getElementById('timer-display');
  if (el) {
    const m = Math.floor(state.timer.seconds / 60);
    const s = state.timer.seconds % 60;
    el.innerText = `${m}:${s.toString().padStart(2, '0')}`;
  }
}

function renderTimerHUD() {
  let hud = document.getElementById('timer-hud');
  if (!hud) {
    hud = document.createElement('div');
    hud.id = 'timer-hud';
    hud.className = 'timer-hud';
    document.body.appendChild(hud);
  }
  hud.innerHTML = `
    <div class="flex items-center gap-md">
      <div id="timer-display" class="font-display" style="font-size: 1.2rem; color: var(--color-primary);">--:--</div>
      <div class="flex gap-xs">
        <button class="btn btn-secondary" onclick="window.adjustTimer(-15)">-15s</button>
        <button class="btn btn-secondary" onclick="window.adjustTimer(15)">+15s</button>
        <button class="btn btn-primary" onclick="window.stopRestTimer()">SKIP</button>
      </div>
    </div>
  `;
  updateTimerUI();
}

// View Management
const views = {
  auth: () => `
    <div class="auth-container">
      <div class="card card-active" style="width: 100%; max-width: 400px; margin: 15vh auto;">
        <h2 class="font-display" style="font-size: 1.5rem; margin-bottom: var(--spacing-md);">GATEWAY ACCESS</h2>
        <div class="flex flex-col gap-md" id="auth-form">
          <input type="email" id="auth-email" class="input-field" placeholder="EMAIL ADDRESS">
          <input type="password" id="auth-pass" class="input-field" placeholder="PASSWORD">
          <div class="flex gap-sm">
             <button class="btn btn-primary" style="flex: 1;" id="btn-signin">SIGN IN</button>
             <button class="btn btn-secondary" style="flex: 1;" id="btn-signup">REGISTER</button>
          </div>
          <p id="auth-error" style="color: var(--color-secondary); font-size: 0.7rem; text-align: center;"></p>
        </div>
      </div>
    </div>
  `,
  dashboard: () => {
    const focuses = generateNextSessionFocus();
    return `
      <div class="coach-note">
        <p class="coach-note-title">ATHLETE_ID: ${state.user?.email.split('@')[0].toUpperCase()}</p>
        <div style="font-size: 0.9rem;">
          <p style="color: var(--color-secondary); margin-bottom: 8px; font-weight: 700;">TACTICAL PRIORITIES:</p>
          <ul style="list-style: none; padding: 0;">
            ${focuses.map(f => `<li><span style="color: var(--color-primary);">»</span> ${f}</li>`).join('')}
          </ul>
        </div>
      </div>
      
      <div class="card card-active">
         <h3 class="font-display" style="font-size: 0.8rem; color: var(--color-primary); margin-bottom: 10px;">BIONIC MEDIA HUD</h3>
         <div class="flex justify-between items-center" style="background: rgba(0,0,0,0.2); padding: 10px;">
            <div class="flex gap-sm">
               <button class="btn btn-secondary" style="font-size: 0.7rem;" onclick="state.audio.paused ? state.audio.play() : state.audio.pause()">PLAY / PAUSE</button>
            </div>
            <div class="flex items-center gap-sm">
               <button class="btn btn-secondary" style="font-size: 0.7rem;" onclick="window.adjustVolume(-0.1)">VOL -</button>
               <button class="btn btn-secondary" style="font-size: 0.7rem;" onclick="window.adjustVolume(0.1)">VOL +</button>
            </div>
         </div>
      </div>
      
    <div class="flex flex-col gap-md">
        <div class="card card-active">
           <h3 class="font-display" style="font-size: 1rem; margin-bottom: 10px;">MISSION START</h3>
           <div class="flex flex-col gap-sm">
              <select id="dashboard-template-selector" class="input-field">
                <option value="">SELECT TACTICAL SPLIT...</option>
                ${state.templates.map((t, i) => `<option value="${i}">${t.name.toUpperCase()}</option>`).join('')}
              </select>
              <button class="btn btn-primary" id="btn-start-templated" style="width: 100%;">INITIALIZE SESSION</button>
           </div>
        </div>
        <div class="flex gap-sm">
           <button class="btn btn-secondary" style="flex: 1;" id="btn-baseline-setup">BASELINE SETUP</button>
           <button class="btn btn-secondary" style="flex: 1;" onclick="window.signOutAthlete()">SIGN OUT</button>
        </div>
      </div>
    `;
  },
  logger: (templateIdx = null) => `
    <div class="flex flex-col gap-md">
      <div class="flex justify-between items-center">
        <h2 class="font-display" style="font-size: 1.5rem;">LIVE LOG</h2>
        <button class="btn btn-primary" id="btn-save-workout">FINISH MISSION</button>
      </div>
      
      <div class="card card-active" id="active-template-header">
        <h3 id="workout-type-display" class="font-display" style="color: var(--color-primary);">
          ${templateIdx !== null ? state.templates[templateIdx].name.toUpperCase() : 'NO SPLIT SELECTED'}
        </h3>
        <p style="font-size: 0.6rem; color: var(--color-on-surface-variant);">SET PROTOCOLS ACTIVE</p>
      </div>

      <div id="exercise-groups-container" class="flex flex-col gap-md">
         ${templateIdx === null ? '<p style="text-align: center; padding: 20px; color: var(--color-on-surface-variant);">ABORT: SELECT SPLIT FROM DASHBOARD</p>' : ''}
      </div>
      
      <button class="btn btn-secondary ${templateIdx === null ? 'hidden' : ''}" id="btn-add-movement">+ REINFORCE WITH MOVEMENT</button>
    </div>
  `,
  history: () => `
    <h2 class="font-display" style="font-size: 1.5rem; margin-bottom: var(--spacing-md);">LOG HISTORY</h2>
    <div class="flex flex-col gap-md">
       ${state.history.length === 0 ? '<p style="text-align: center; color: var(--color-on-surface-variant);">No history available.</p>' : ''}
       ${state.history.map(w => `
         <div class="card" style="background: var(--color-surface-high);">
           <div class="flex justify-between items-center">
              <p style="font-size: 0.7rem; color: var(--color-primary); font-weight: 700;">${new Date(w.date).toLocaleDateString()}</p>
              <div class="flex gap-sm">
                <button class="btn btn-secondary" style="font-size: 0.6rem; padding: 2px 8px;" onclick="window.handleEditHistory('${w.id}')">EDIT</button>
                <button class="btn-danger" onclick="window.handleDeleteHistory('${w.id}')">DETACH</button>
              </div>
           </div>
           <h3 style="margin: 5px 0; text-transform: uppercase;">${w.type}</h3>
           <div class="flex flex-col gap-sm" style="margin-top: 10px;">
             ${w.exercises.map(e => `
               <div style="padding: 10px; background: rgba(0,0,0,0.2); border-left: 2px solid var(--color-primary);">
                 <p style="font-weight: 900; font-size: 0.8rem; margin-bottom: 5px;">${e.name.toUpperCase()}</p>
                 <div class="flex flex-col gap-xs">
                    ${e.sets.map((s, si) => `
                      <div class="flex justify-between" style="font-size: 0.75rem;">
                        <span>SET ${si+1} ${s.isDrop ? '[DROP]' : ''}</span>
                        <span>${s.weight}kg x ${s.reps}</span>
                      </div>
                    `).join('')}
                 </div>
               </div>
             `).join('')}
           </div>
         </div>
       `).join('')}
    </div>
  `,
  insights: () => `<div class="coach-note">AI Insights active for ${state.user?.email}</div>`
};

// Intelligence
function generateNextSessionFocus() {
  if (state.history.length === 0) return ["Initialize session for AI focus."];
  const last = state.history[0];
  return last.exercises.map(ex => `Optimize ${ex.name} volume.`).slice(0, 3);
}

// Rendering Core
function render(templateIdx = null) {
  const app = document.querySelector('#app');
  const nav = document.querySelector('.hud-tab-bar');
  if (!app) return;
  
  if (state.activeView === 'auth') {
    nav.classList.add('hidden');
    app.innerHTML = views.auth();
  } else if (state.activeView === 'editor') {
    nav.classList.remove('hidden');
    app.innerHTML = views.logger(null, true);
    loadWorkoutToEditor(state.editWorkoutId);
  } else {
    nav.classList.remove('hidden');
    app.innerHTML = `
      <div id="sync-status-bar" class="sync-status ${state.syncQueueCount > 0 ? '' : 'hidden'}">
        <div class="pulse-dot"></div> SYNCING TACTICAL DATA... [${state.syncQueueCount} PENDING]
      </div>
      ${views[state.activeView](templateIdx)}
    `;
  }
  setupListeners();
}

function setupListeners() {
  // Global Tabs
  document.querySelectorAll('.hud-tab').forEach(tab => {
    tab.onclick = () => {
      document.querySelectorAll('.hud-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      state.activeView = tab.dataset.view;
      render();
    };
  });

  // Auth Logic
  if (state.activeView === 'auth') {
    const errorEl = document.getElementById('auth-error');
    document.getElementById('btn-signin').onclick = async () => {
      const e = document.getElementById('auth-email').value.trim();
      const p = document.getElementById('auth-pass').value.trim();
      if (!e || !p) { errorEl.innerText = "PROTOCOL ERROR: EMAIL AND PASSWORD REQUIRED."; return; }
      try { await signIn(e, p); } catch(err) { errorEl.innerText = err.message; }
    };
    document.getElementById('btn-signup').onclick = async () => {
      const e = document.getElementById('auth-email').value.trim();
      const p = document.getElementById('auth-pass').value.trim();
      if (!e || !p) { errorEl.innerText = "PROTOCOL ERROR: EMAIL AND PASSWORD REQUIRED."; return; }
      try { await signUp(e, p); } catch(err) { errorEl.innerText = err.message; }
    };
  }

  // Dashboard Logic
  if (state.activeView === 'dashboard') {
    document.getElementById('btn-start-templated').onclick = () => {
      const idx = document.getElementById('dashboard-template-selector').value;
      if (idx === "") {
        alert("PROTOCOL ERROR: SELECT TRAINING SPLIT TO PROCEED.");
        return;
      }
      state.activeView = 'logger';
      render(idx);
      // Auto-load template movements
      const template = state.templates[idx];
      template.exercises.forEach(ex => {
        const gid = addExerciseGroup(ex.name);
        for(let i=0; i<ex.sets; i++) addSetRow(gid);
      });
    };

    document.getElementById('btn-baseline-setup').onclick = () => {
      showOnboarding();
    };
  }

  // Logger Logic
  if (state.activeView === 'logger') {
    const btnAdd = document.getElementById('btn-add-movement');
    if (btnAdd) btnAdd.onclick = () => addExerciseGroup();
    document.getElementById('btn-save-workout').onclick = handleSaveWorkout;
  }
}

// Connectivity
function setupConnectivityMonitoring() {
  window.addEventListener('online', async () => {
    state.syncQueueCount = 0; // Will be updated by flush
    render();
    if (state.user) await flushSyncQueue(state.user.uid);
    state.history = await getWorkoutHistory(state.user.uid);
    render();
  });
  window.addEventListener('offline', () => render());
}

// Media Lifecycle
function setupMediaSession() {
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: 'NthRep | STRENGTH ENGINE',
      artist: 'KINETIC COACH',
      album: 'TACTICAL AUDIO',
      artwork: [{ src: '/nthrep_logo.png', sizes: '512x512', type: 'image/png' }]
    });

    navigator.mediaSession.setActionHandler('play', () => {
      state.audio.play();
      render();
    });
    navigator.mediaSession.setActionHandler('pause', () => {
      state.audio.pause();
      render();
    });
  }
}

window.adjustVolume = (d) => {
  state.audio.volume = Math.max(0, Math.min(1, state.audio.volume + d));
  render();
};

// Persistence Logic
function autoSaveActiveSession() {
  if (!state.user || state.activeView !== 'logger') return;
  
  const type = document.getElementById('workout-type-display').innerText;
  const exercises = Array.from(document.querySelectorAll('.exercise-group')).map(g => ({
    name: g.querySelector('.exercise-name-input').value,
    sets: Array.from(g.querySelectorAll('.set-row')).map(r => ({
      weight: r.querySelector('.set-weight').value,
      reps: r.querySelector('.set-reps').value,
      failure: r.querySelector('.set-failure').checked,
      isDrop: r.querySelector('.set-drop').checked,
      isLogged: r.classList.contains('is-logged')
    }))
  }));

  localStorage.setItem(`nthrep_session_${state.user.uid}`, JSON.stringify({ type, exercises, timestamp: Date.now() }));
}

function clearPersistentSession() {
  if (state.user) localStorage.removeItem(`nthrep_session_${state.user.uid}`);
}

function showResumeDialog() {
  const overlay = document.createElement('div');
  overlay.id = 'resume-overlay';
  overlay.className = 'overlay-full flex flex-col items-center justify-center gap-lg';
  overlay.innerHTML = `
    <h1 class="font-display" style="font-size: 2rem; color: var(--color-primary);">RESUME MISSION?</h1>
    <p style="text-align: center; color: var(--color-on-surface-variant);">INCOMPLETE TACTICAL DATA DETECTED FROM ${new Date(state.activeSessionData.timestamp).toLocaleTimeString()}</p>
    <div class="flex flex-col gap-sm" style="width: 80%;">
       <button class="btn btn-primary" onclick="window.resumeSession()">CONTINUE SESSION</button>
       <button class="btn btn-secondary" onclick="window.discardSession()">DISCARD MISSION</button>
    </div>
  `;
  document.body.appendChild(overlay);
}

window.resumeSession = () => {
  document.getElementById('resume-overlay').remove();
  state.activeView = 'logger';
  render();
  const data = state.activeSessionData;
  document.getElementById('workout-type-display').innerText = data.type;
  data.exercises.forEach(ex => {
    const gid = addExerciseGroup(ex.name);
    ex.sets.forEach(s => {
      addSetRow(gid);
      const row = document.querySelector(`#sets-container-${gid}`).lastChild;
      row.querySelector('.set-weight').value = s.weight;
      row.querySelector('.set-reps').value = s.reps;
      row.querySelector('.set-failure').checked = s.failure;
      row.querySelector('.set-drop').checked = s.isDrop;
      if (s.isLogged) {
        row.classList.add('is-logged');
        row.querySelectorAll('input').forEach(i => i.disabled = true);
        row.querySelector('.btn-log-set').disabled = true;
        row.querySelector('.btn-log-set').innerText = 'DONE';
      }
      if (s.isDrop) row.classList.add('drop-set-row');
    });
  });
};

window.discardSession = () => {
  document.getElementById('resume-overlay').remove();
  clearPersistentSession();
  state.activeView = 'dashboard';
  render();
};

// Logger Actions
function addExerciseGroup(name = '') {
  const container = document.getElementById('exercise-groups-container');
  if (!container) return;
  const gid = 'gid-' + Math.random().toString(36).substr(2, 9);
  const div = document.createElement('div');
  div.className = 'card card-active exercise-group';
  div.innerHTML = `
    <div class="flex justify-between items-center" style="margin-bottom: 10px;">
      <input type="text" class="input-field exercise-name-input" placeholder="MOVEMENT" value="${name}" style="font-weight: 700; width: 80%;">
      <button class="btn-danger" onclick="this.parentElement.parentElement.remove()">DETACH</button>
    </div>
    <div class="sets-container" id="sets-container-${gid}"></div>
    <button class="btn btn-secondary btn-add-set" style="width: 100%; margin-top: 10px;">+ ADD SET</button>
  `;
  container.appendChild(div);
  div.querySelector('.btn-add-set').onclick = () => { addSetRow(gid); autoSaveActiveSession(); };
  div.querySelector('.exercise-name-input').oninput = autoSaveActiveSession;
  return gid;
}

function addSetRow(gid) {
  const container = document.getElementById(`sets-container-${gid}`);
  if (!container) return;
  const row = document.createElement('div');
  row.className = 'set-row';
  row.innerHTML = `
    <span style="font-size: 0.7rem; font-weight: 900;">${container.children.length + 1}</span>
    <input type="number" class="input-field set-weight" placeholder="KG">
    <input type="number" class="input-field set-reps" placeholder="REPS">
    <div class="flex flex-col items-center">
      <label style="font-size: 0.4rem;">FAIL</label>
      <input type="checkbox" class="set-failure">
    </div>
    <div class="flex flex-col items-center">
      <label style="font-size: 0.4rem;">DROP</label>
      <input type="checkbox" class="set-drop">
    </div>
    <button class="btn btn-primary btn-log-set" style="font-size: 0.6rem;">LOG</button>
  `;
  row.querySelector('.set-drop').onchange = (e) => {
    row.classList.toggle('drop-set-row', e.target.checked);
  };
  row.querySelector('.btn-log-set').onclick = (e) => {
    startRestTimer(180);
    row.classList.add('is-logged');
    row.querySelectorAll('input').forEach(i => i.disabled = true);
    e.target.disabled = true;
    e.target.innerText = 'DONE';
    autoSaveActiveSession();
  };
  row.querySelectorAll('input').forEach(i => i.oninput = autoSaveActiveSession);
  row.querySelectorAll('input[type="checkbox"]').forEach(i => i.onchange = autoSaveActiveSession);
  container.appendChild(row);
}

async function handleSaveWorkout() {
  const type = document.getElementById('workout-type-display').innerText;
  if (type === 'NO SPLIT SELECTED') {
    alert("CRITICAL ERROR: NO TACTICAL SPLIT INITIALIZED. PLEASE START FROM THE DASHBOARD.");
    return;
  }
  
  const exercises = Array.from(document.querySelectorAll('.exercise-group')).map(g => ({
    name: g.querySelector('.exercise-name-input').value.trim(),
    sets: Array.from(g.querySelectorAll('.set-row')).map(r => {
      const w = r.querySelector('.set-weight').value;
      const rp = r.querySelector('.set-reps').value;
      return {
        weight: parseFloat(w) || 0,
        reps: parseInt(rp) || 0,
        failure: r.querySelector('.set-failure').checked,
        isDrop: r.querySelector('.set-drop').checked,
        isValid: w !== '' && rp !== '' // Strict check for entry
      };
    })
  }));

  const validExercises = exercises.filter(ex => ex.name && ex.sets.length > 0);
  const unloggedSets = exercises.some(ex => ex.sets.some(s => !s.isLogged));

  if (validExercises.length === 0) {
    alert("MISSION ABORTED: AT LEAST ONE NAMED MOVEMENT IS REQUIRED.");
    return;
  }
  
  if (unloggedSets) {
    alert("PROTOCOL ERROR: ALL SETS MUST BE LOGGED BEFORE FINALIZING SESSION.");
    return;
  }

  try {
    const btn = document.getElementById('btn-save-workout');
    btn.innerText = "UPLOADING...";
    btn.disabled = true;
    
    if (state.activeView === 'editor') {
      await updateWorkout(state.editWorkoutId, { type, exercises }, state.user.uid);
      state.editWorkoutId = null;
    } else {
      await saveWorkout({ type, exercises }, state.user.uid);
    }
    clearPersistentSession();
    state.history = await getWorkoutHistory(state.user.uid);
    state.activeView = 'dashboard';
    render();
  } catch (err) {
    alert("UPLINK FAILED: " + err.message);
    const btn = document.getElementById('btn-save-workout');
    btn.innerText = "RETRY SAVE";
    btn.disabled = false;
  }
}

// Global Helpers
window.adjustTimer = (d) => { state.timer.seconds += d; updateTimerUI(); };
window.stopRestTimer = stopRestTimer;
window.signOutAthlete = () => signOutUser();
window.handleDeleteHistory = async (id) => {
  if (confirm("Permanently detach this data record?")) {
    await deleteWorkout(id, state.user.uid);
    state.history = await getWorkoutHistory(state.user.uid);
    render();
  }
};

window.handleEditHistory = (id) => {
  state.activeView = 'editor';
  state.editWorkoutId = id;
  render();
};

function loadWorkoutToEditor(id) {
  const workout = state.history.find(w => w.id === id);
  if (!workout) return;
  document.getElementById('workout-type-display').innerText = workout.type;
  workout.exercises.forEach(ex => {
    const gid = addExerciseGroup(ex.name);
    ex.sets.forEach(s => {
      const rid = addSetRow(gid);
      const row = document.querySelector(`#sets-container-${gid}`).lastChild;
      row.querySelector('.set-weight').value = s.weight;
      row.querySelector('.set-reps').value = s.reps;
      row.querySelector('.set-failure').checked = s.failure;
      row.querySelector('.set-drop').checked = s.isDrop;
      if (s.isDrop) row.classList.add('drop-set-row');
    });
  });
}

window.hideOB = () => { document.getElementById('onboarding-overlay').classList.add('hidden'); localStorage.setItem('nthrep_onboarding_skipped', 'true'); };
window.goOB = (s) => { state.onboardingStep = s; renderOnboarding(); };
window.finishOB = async () => { 
  state.templates = state.tempTemplates.filter(t => t.name); 
  await saveTemplates(state.templates, state.user.uid); 
  window.hideOB(); 
  render(); 
};
window.addObW = () => { state.tempTemplates.push({ name: '', exercises: [{ name: '', sets: 3, repRange: { min: 8, max: 12 } }] }); renderOnboarding(); };
window.removeObW = (i) => { state.tempTemplates.splice(i, 1); renderOnboarding(); };
window.addObEx = (wi) => { state.tempTemplates[wi].exercises.push({ name: '', sets: 3, repRange: { min: 8, max: 12 } }); renderOnboarding(); };
window.removeObEx = (wi, ei) => { state.tempTemplates[wi].exercises.splice(ei, 1); renderOnboarding(); };
function showOnboarding() { 
  state.tempTemplates = [{ name: '', exercises: [{ name: '', sets: 3, repRange: { min: 8, max: 12 } }] }]; 
  state.onboardingStep = 1;
  renderOnboarding(); 
}

function renderOnboarding() {
  const overlay = document.getElementById('onboarding-overlay');
  overlay.classList.remove('hidden');
  const body = overlay.querySelector('.modal-body');
  const footer = overlay.querySelector('.modal-footer');
  
  if (state.onboardingStep === 1) {
    body.innerHTML = `
      <p style="font-size: 0.8rem; margin-bottom: 15px; color: var(--color-on-surface-variant);">Register your tactical splits (e.g., Push, Pull, Legs).</p>
      <div id="ob-splits-container" class="flex flex-col gap-sm">
        ${state.tempTemplates.map((t, i) => `
          <div class="flex gap-sm">
            <input type="text" class="input-field" value="${t.name}" 
                   oninput="state.tempTemplates[${i}].name=this.value" placeholder="SPLIT NAME">
            <button class="btn btn-secondary" onclick="window.removeObW(${i})">X</button>
          </div>
        `).join('')}
      </div>
      <button class="btn btn-secondary" style="width: 100%; margin-top: 10px;" onclick="window.addObW()">+ ADD SPLIT</button>
    `;
    footer.innerHTML = `
      <button class="btn btn-secondary" onclick="window.hideOB()">SKIP</button>
      <button class="btn btn-primary" onclick="if(state.tempTemplates.every(t => t.name.trim())) { window.goOB(2) } else { alert('PROTOCOL ERROR: ALL SPLITS MUST BE NAMED.') }">NEXT</button>
    `;
  } else {
    body.innerHTML = `
      <p style="font-size: 0.8rem; margin-bottom: 15px; color: var(--color-on-surface-variant);">Define movements for each split.</p>
      <div class="flex flex-col gap-lg">
        ${state.tempTemplates.map((t, wi) => `
          <div class="card" style="background: rgba(255,255,255,0.02);">
            <h3 class="font-display" style="font-size: 0.8rem; color: var(--color-primary);">${t.name.toUpperCase() || 'UNTITLED SPLIT'}</h3>
            <div class="flex flex-col gap-sm" style="margin-top: 10px;">
              ${t.exercises.map((ex, ei) => `
                <div class="flex flex-col gap-xs" style="padding: 10px; background: rgba(0,0,0,0.2);">
                  <div class="flex gap-sm">
                    <input type="text" class="input-field" value="${ex.name}" 
                           oninput="state.tempTemplates[${wi}].exercises[${ei}].name=this.value" placeholder="MOVEMENT">
                    <button class="btn-danger" onclick="window.removeObEx(${wi}, ${ei})">X</button>
                  </div>
                  <div class="flex gap-sm items-center">
                    <span style="font-size: 0.6rem;">SETS:</span>
                    <input type="number" class="input-field" value="${ex.sets}" 
                           oninput="state.tempTemplates[${wi}].exercises[${ei}].sets=parseInt(this.value)" style="width: 50px;">
                    <span style="font-size: 0.6rem;">REPS:</span>
                    <input type="number" class="input-field" value="${ex.repRange.min}" 
                           oninput="state.tempTemplates[${wi}].exercises[${ei}].repRange.min=parseInt(this.value)" style="width: 50px;">
                    <span>-</span>
                    <input type="number" class="input-field" value="${ex.repRange.max}" 
                           oninput="state.tempTemplates[${wi}].exercises[${ei}].repRange.max=parseInt(this.value)" style="width: 50px;">
                  </div>
                </div>
              `).join('')}
            </div>
            <button class="btn btn-secondary" style="width: 100%; margin-top: 10px; font-size: 0.7rem;" 
                    onclick="window.addObEx(${wi})">+ ADD MOVEMENT</button>
          </div>
        `).join('')}
      </div>
    `;
    footer.innerHTML = `
      <button class="btn btn-secondary" onclick="window.goOB(1)">BACK</button>
      <button class="btn btn-primary" onclick="if(state.tempTemplates.every(t => t.exercises.length > 0 && t.exercises.every(e => e.name.trim() && e.sets > 0))) { window.finishOB() } else { alert('PROTOCOL ERROR: ALL MOVEMENTS MUST BE NAMED WITH AT LEAST 1 SET.') }">FINISH TACTICAL SETUP</button>
    `;
  }
}

init();
