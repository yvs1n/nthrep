// NthRep - FIREBASE CORE ENGINE
import { initializeApp } from "firebase/app";
import { 
  getFirestore, collection, addDoc, query, orderBy, limit, 
  getDocs, setDoc, doc, getDoc, deleteDoc, updateDoc 
} from "firebase/firestore";
import { 
  getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, 
  onAuthStateChanged, signOut 
} from "firebase/auth";

// Production Configuration
const firebaseConfig = {
  apiKey: "AIzaSyDtzN4pX9HHCIuM62bUvQw1U8YKdvypyT0",
  authDomain: "nthrep.firebaseapp.com",
  projectId: "nthrep",
  storageBucket: "nthrep.firebasestorage.app",
  messagingSenderId: "925398594705",
  appId: "1:925398594705:web:138b31b34e3b6469c2bb30"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);

// Authentication Wrappers
export const signUp = (email, pass) => createUserWithEmailAndPassword(auth, email, pass);
export const signIn = (email, pass) => signInWithEmailAndPassword(auth, email, pass);
export const signOutUser = () => signOut(auth);
export const onAuthChange = (callback) => onAuthStateChanged(auth, callback);

const LOCAL_STORAGE_HISTORY = "nthrep_history";
const SYNC_QUEUE = "nthrep_sync_queue";

// Secure Data Layer
export async function saveWorkout(workoutData, uid) {
  if (!uid) throw new Error("Auth Required");
  const fullData = { ...workoutData, date: new Date().toISOString() };
  
  if (!navigator.onLine) {
    queueSyncTask({ type: 'CREATE', data: fullData, uid });
    return "QUEUED";
  }

  // Save to Firebase
  const docRef = await addDoc(collection(db, "users", uid, "workouts"), fullData);
  
  // Update local cache
  const history = JSON.parse(localStorage.getItem(LOCAL_STORAGE_HISTORY) || "[]");
  history.unshift({ id: docRef.id, ...fullData });
  localStorage.setItem(LOCAL_STORAGE_HISTORY, JSON.stringify(history.slice(0, 50)));
  
  return docRef.id;
}

export async function updateWorkout(workoutId, workoutData, uid) {
  if (!uid) return;
  const fullData = { ...workoutData, lastEdited: new Date().toISOString() };

  if (!navigator.onLine) {
    queueSyncTask({ type: 'UPDATE', id: workoutId, data: fullData, uid });
    return "QUEUED";
  }

  await updateDoc(doc(db, "users", uid, "workouts", workoutId), fullData);
  
  // Update cache
  const history = JSON.parse(localStorage.getItem(LOCAL_STORAGE_HISTORY) || "[]");
  const idx = history.findIndex(w => w.id === workoutId);
  if (idx !== -1) {
    history[idx] = { ...history[idx], ...fullData };
    localStorage.setItem(LOCAL_STORAGE_HISTORY, JSON.stringify(history));
  }
}

function queueSyncTask(task) {
  const queue = JSON.parse(localStorage.getItem(SYNC_QUEUE) || "[]");
  queue.push(task);
  localStorage.setItem(SYNC_QUEUE, JSON.stringify(queue));
  if (window.state) {
    window.state.syncQueueCount = queue.length;
  }
}

export async function flushSyncQueue(uid) {
  if (!navigator.onLine || !uid) return;
  const queue = JSON.parse(localStorage.getItem(SYNC_QUEUE) || "[]");
  if (queue.length === 0) return;

  for (const task of queue) {
    try {
      if (task.uid !== uid) continue;
      if (task.type === 'CREATE') {
        await addDoc(collection(db, "users", uid, "workouts"), task.data);
      } else if (task.type === 'UPDATE') {
        await updateDoc(doc(db, "users", uid, "workouts", task.id), task.data);
      }
    } catch (e) {
      console.error("Sync failed for task:", task, e);
    }
  }

  localStorage.setItem(SYNC_QUEUE, "[]");
  if (window.state) window.state.syncQueueCount = 0;
}

export async function deleteWorkout(workoutId, uid) {
  if (!uid) return;
  await deleteDoc(doc(db, "users", uid, "workouts", workoutId));
  
  // Update local cache
  const history = JSON.parse(localStorage.getItem(LOCAL_STORAGE_HISTORY) || "[]");
  const filtered = history.filter(w => w.id !== workoutId);
  localStorage.setItem(LOCAL_STORAGE_HISTORY, JSON.stringify(filtered));
}

export async function getWorkoutHistory(uid) {
  if (!uid) return JSON.parse(localStorage.getItem(LOCAL_STORAGE_HISTORY) || "[]");
  
  try {
    const q = query(collection(db, "users", uid, "workouts"), orderBy("date", "desc"), limit(20));
    const querySnapshot = await getDocs(q);
    const remote = querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    localStorage.setItem(LOCAL_STORAGE_HISTORY, JSON.stringify(remote));
    return remote;
  } catch (e) {
    console.error("Firestore fetch error:", e);
    return JSON.parse(localStorage.getItem(LOCAL_STORAGE_HISTORY) || "[]");
  }
}

export async function saveTemplates(templates, uid) {
  if (!uid) return;
  await setDoc(doc(db, "users", uid, "settings", "profile"), { templates });
}

export async function getTemplates(uid) {
  if (!uid) return [];
  try {
    const docSnap = await getDoc(doc(db, "users", uid, "settings", "profile"));
    if (docSnap.exists()) {
      return docSnap.data().templates || [];
    }
  } catch (e) {
    console.error("Template fetch error:", e);
  }
  return [];
}

export { auth, db };
