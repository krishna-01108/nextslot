import "./style.css";
import { PipecatClient } from "@pipecat-ai/client-js";
import { SmallWebRTCTransport } from "@pipecat-ai/small-webrtc-transport";

const $ = (id) => document.getElementById(id);

const THEME_KEY = "nextslot-theme";

const CLINIC_DOCTORS = [
  { name: "Dr. Anjali Sharma", speciality: "General Physician", fee: 400 },
  { name: "Dr. Rohit Verma", speciality: "Pediatrician", fee: 500 },
  { name: "Dr. Meera Iyer", speciality: "Dermatologist", fee: 600 },
];

const headerThemeBtn = $("header-theme-btn");
const stateLabelEl = $("state-label");
const statusEl = $("status");
const substatusEl = $("substatus");
const callTimerEl = $("call-timer");
const aiSpotlightEl = $("ai-spotlight");
const aiSpotlightTextEl = $("ai-spotlight-text");
const errorBannerEl = $("error-banner");
const errorTextEl = $("error-text");

const orbTapTrigger = $("orb-tap-trigger");
const mainBtn = $("main-btn");
const mainBtnLabel = $("main-btn-label");
const muteBtn = $("mute-btn");
const muteLabel = $("mute-label");

const cardEl = $("card");
const logEl = $("log");
const transcriptBody = logEl.parentElement;
const transcriptEmptyEl = $("transcript-empty");
const msgCountEl = $("msg-count");
const audioEl = $("bot-audio");
const toastEl = $("app-toast");

let client = null;
let active = false;
let micMuted = false;
let callStartTime = null;
let timerInterval = null;
let messageCount = 0;
let interimRow = null;
let smoothedLevel = 0;
let callAttemptId = 0;
let toastTimer = null;

/* ---------------- Theme Management ---------------- */
function applyTheme(choice) {
  if (choice === "light" || choice === "dark") {
    document.documentElement.dataset.theme = choice;
    try {
      localStorage.setItem(THEME_KEY, choice);
    } catch {}
  } else {
    delete document.documentElement.dataset.theme;
  }
}

function initTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "light" || saved === "dark") applyTheme(saved);
  } catch {}
}

headerThemeBtn?.addEventListener("click", () => {
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  const current = document.documentElement.dataset.theme || (prefersDark ? "dark" : "light");
  applyTheme(current === "dark" ? "light" : "dark");
});

/* ---------------- Helpers ---------------- */
function showToast(message) {
  if (toastTimer) clearTimeout(toastTimer);
  toastEl.textContent = message;
  toastEl.hidden = false;
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 2400);
}

function formatAppointmentTime(timeStr) {
  if (!timeStr || !timeStr.includes(":")) return timeStr || "";
  const [hStr, mStr] = timeStr.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return timeStr;
  const suffix = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 || 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${suffix}`;
}

function formatAppointmentDate(dateStr) {
  if (!dateStr) return "";
  const parsed = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function getDoctorMeta(doctorName) {
  const found = CLINIC_DOCTORS.find((d) =>
    doctorName?.toLowerCase().includes(d.name.toLowerCase())
  );
  return found || { name: doctorName || "Clinic Specialist", speciality: "Consultation", fee: 400 };
}

/* ---------------- 6-State Voice Machine ---------------- */
const PHASE_META = {
  ready: {
    pill: "Ready to listen",
    title: "Ready to listen",
    sub: "Tap below and speak naturally in Hindi or English.",
    step: null,
  },
  connecting: {
    pill: "Connecting",
    title: "Connecting to Sunrise Clinic…",
    sub: "Setting up secure HD clinic voice line.",
    step: "listen",
  },
  listen: {
    pill: "Listening",
    title: "Listening to your request",
    sub: "बोलिए — say a doctor, symptom, or preferred day.",
    step: "listen",
  },
  understand: {
    pill: "Understanding",
    title: "Understanding your request",
    sub: "Processing your speech…",
    step: "understand",
  },
  doctors: {
    pill: "Checking Doctors",
    title: "Finding available doctors",
    sub: "Looking up live Sunrise Clinic schedules & slots…",
    step: "doctors",
  },
  confirm: {
    pill: "Confirming",
    title: "Confirming appointment",
    sub: "Reviewing slot details before finalizing.",
    step: "confirm",
  },
  booked: {
    pill: "Booked",
    title: "Booking successful",
    sub: "Your appointment pass is ready below.",
    step: "booked",
  },
};

const STEP_ORDER = ["listen", "understand", "doctors", "confirm"];

function updateJourneySteps(phase) {
  const activeStep = PHASE_META[phase]?.step;
  const activeIdx = activeStep === "booked" ? STEP_ORDER.length : STEP_ORDER.indexOf(activeStep);

  document.querySelectorAll(".journey-step").forEach((el) => {
    const idx = STEP_ORDER.indexOf(el.dataset.step);
    el.classList.toggle("is-done", activeIdx > idx);
    el.classList.toggle("is-active", activeIdx === idx);
  });
}

function inferPhaseFromBotText(text) {
  const lower = (text || "").toLowerCase();
  if (/kya yeh sahi hai|confirm|read back|book kar|final/i.test(lower)) return "confirm";
  if (/doctor|anjali|rohit|meera|slot|baje|available|free|fee/i.test(lower)) return "doctors";
  return null;
}

function setVoiceState(transportState, phase = "ready", customTitle, customSub) {
  document.body.dataset.state = transportState;
  document.body.dataset.phase = phase;
  active = transportState !== "idle";

  const meta = PHASE_META[phase] || PHASE_META.ready;
  stateLabelEl.textContent = micMuted && active ? "Muted" : meta.pill;
  statusEl.textContent = customTitle || meta.title;
  substatusEl.textContent =
    customSub || (micMuted && active ? "Microphone is muted. Tap Unmute to speak." : meta.sub);

  mainBtnLabel.textContent =
    transportState === "connecting"
      ? "Cancel"
      : active
      ? "End Call"
      : "बात शुरू करें · Start Talking";

  muteBtn.hidden = !active || transportState === "connecting";
  updateJourneySteps(phase);

  if (transportState === "idle" || transportState === "connecting" || transportState === "thinking") {
    resetAudioLevel();
  }
}

/* ---------------- Timer & Audio Visualizer ---------------- */
function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const mins = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const secs = String(totalSeconds % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

function startTimer() {
  stopTimer();
  callStartTime = Date.now();
  callTimerEl.textContent = "00:00";
  callTimerEl.hidden = false;
  timerInterval = setInterval(() => {
    callTimerEl.textContent = formatDuration(Date.now() - callStartTime);
  }, 1000);
}

function stopTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  callStartTime = null;
  callTimerEl.hidden = true;
}

function setAudioLevel(rawLevel) {
  const clamped = Math.max(0, Math.min(1, Number(rawLevel) || 0));
  smoothedLevel = smoothedLevel * 0.62 + clamped * 0.38;
  document.documentElement.style.setProperty("--audio-level", smoothedLevel.toFixed(3));
}

function resetAudioLevel() {
  smoothedLevel = 0;
  document.documentElement.style.setProperty("--audio-level", "0");
}

function showError(msg) {
  if (!msg) {
    errorBannerEl.hidden = true;
    errorTextEl.textContent = "";
    return;
  }
  errorTextEl.textContent = msg;
  errorBannerEl.hidden = false;
}

function setMuteUI(muted) {
  micMuted = muted;
  document.body.dataset.muted = String(muted);
  muteBtn.setAttribute("aria-pressed", String(muted));
  muteLabel.textContent = muted ? "Unmute" : "Mute";
  if (active) {
    stateLabelEl.textContent = muted ? "Muted" : PHASE_META[document.body.dataset.phase]?.pill || "Listening";
    if (muted) resetAudioLevel();
  }
}

/* ---------------- Live Transcript ---------------- */
function formatClockTime() {
  return new Date().toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function updateTranscriptCounter() {
  const hasAny = messageCount > 0 || Boolean(interimRow);
  transcriptEmptyEl.hidden = hasAny;
  msgCountEl.hidden = messageCount === 0;
  msgCountEl.textContent = String(messageCount);
  document.body.dataset.hasTranscript = String(hasAny || !cardEl.hidden);
}

function createMessageRow(role, text, isInterim = false) {
  const row = document.createElement("div");
  row.className = `msg-row ${role}`;

  const meta = document.createElement("div");
  meta.className = "msg-meta";
  const speaker = document.createElement("span");
  speaker.textContent = role === "user" ? "You" : "Priya";
  const time = document.createElement("span");
  time.className = "msg-time";
  time.textContent = formatClockTime();
  meta.append(speaker, time);

  const bubble = document.createElement("div");
  bubble.className = `line ${role}${isInterim ? " interim" : ""}`;
  bubble.textContent = text;

  row.append(meta, bubble);
  return row;
}

function scrollTranscriptToBottom() {
  transcriptBody.scrollTop = transcriptBody.scrollHeight;
}

function addLine(role, text) {
  if (!text || !text.trim()) return;
  const clean = text.trim();
  if (role === "user" && interimRow) {
    interimRow.remove();
    interimRow = null;
  }
  if (role === "bot") {
    aiSpotlightTextEl.textContent = clean;
    aiSpotlightEl.hidden = false;
    const inferred = inferPhaseFromBotText(clean);
    if (inferred && document.body.dataset.phase !== "booked") {
      setVoiceState(document.body.dataset.state, inferred);
    }
  }
  logEl.appendChild(createMessageRow(role, clean, false));
  messageCount += 1;
  updateTranscriptCounter();
  scrollTranscriptToBottom();
}

function handleUserTranscript(t) {
  if (!t || !t.text || !t.text.trim()) return;
  if (t.final) {
    addLine("user", t.text);
    return;
  }
  if (!interimRow) {
    interimRow = createMessageRow("user", t.text.trim(), true);
    logEl.appendChild(interimRow);
  } else {
    const bubble = interimRow.querySelector(".line");
    if (bubble) bubble.textContent = t.text.trim();
  }
  updateTranscriptCounter();
  scrollTranscriptToBottom();
}

function clearTranscript() {
  logEl.replaceChildren();
  interimRow = null;
  messageCount = 0;
  aiSpotlightEl.hidden = true;
  aiSpotlightTextEl.textContent = "";
  updateTranscriptCounter();
}

/* ---------------- Booking Confirmation Pass ---------------- */
function showCard(d) {
  const docMeta = getDoctorMeta(d.doctor);
  cardEl.replaceChildren();

  const header = document.createElement("div");
  header.className = "booking-pass-header";
  const check = document.createElement("div");
  check.className = "booking-check-icon";
  check.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12" /></svg>`;
  const titleWrap = document.createElement("div");
  const h3 = document.createElement("h3");
  h3.textContent = "Booking Successful";
  const p = document.createElement("p");
  p.textContent = "Sunrise Clinic · Appointment Pass";
  titleWrap.append(h3, p);
  header.append(check, titleWrap);

  const dl = document.createElement("dl");
  dl.className = "booking-grid";
  [
    ["Doctor", d.doctor || docMeta.name, true],
    ["Date", formatAppointmentDate(d.date), true],
    ["Time", formatAppointmentTime(d.time), false],
    ["Fee", `₹${docMeta.fee}`, false],
  ].forEach(([lbl, val, full]) => {
    const wrap = document.createElement("div");
    wrap.className = `booking-field${full ? " full" : ""}`;
    const dt = document.createElement("dt");
    dt.textContent = lbl;
    const dd = document.createElement("dd");
    dd.textContent = val;
    wrap.append(dt, dd);
    dl.append(wrap);
  });

  const idStrip = document.createElement("div");
  idStrip.className = "booking-id-strip";
  const idLeft = document.createElement("div");
  const idLbl = document.createElement("span");
  idLbl.className = "booking-id-label";
  idLbl.textContent = "Booking ID";
  const idVal = document.createElement("span");
  idVal.className = "booking-id-value";
  idVal.textContent = `#${d.appointment_id}`;
  idLeft.append(idLbl, idVal);

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "copy-btn";
  copyBtn.textContent = "Copy ID";
  copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(String(d.appointment_id));
      copyBtn.textContent = "Copied!";
      showToast(`Copied Booking ID #${d.appointment_id}`);
    } catch {}
  });
  idStrip.append(idLeft, copyBtn);

  cardEl.append(header, dl, idStrip);
  cardEl.hidden = false;
  document.body.dataset.hasTranscript = "true";
  setVoiceState(document.body.dataset.state || "speaking", "booked");
  showToast(`Appointment confirmed (#${d.appointment_id})`);
  cardEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

/* ---------------- Pipecat Call Lifecycle ---------------- */
async function startCall() {
  const attempt = ++callAttemptId;
  showError(null);
  cardEl.hidden = true;
  clearTranscript();
  setMuteUI(false);
  setVoiceState("connecting", "connecting");

  try {
    const nextClient = new PipecatClient({
      transport: new SmallWebRTCTransport(),
      enableMic: true,
      enableCam: false,
      callbacks: {
        onBotReady: () => {
          if (attempt !== callAttemptId) return;
          startTimer();
          setVoiceState("listening", "listen");
        },
        onUserStartedSpeaking: () => {
          if (attempt !== callAttemptId) return;
          if (!micMuted) setVoiceState("listening", "listen");
        },
        onUserStoppedSpeaking: () => {
          if (attempt !== callAttemptId) return;
          setVoiceState("thinking", "understand");
        },
        onLLMFunctionCallStarted: (data) => {
          if (attempt !== callAttemptId) return;
          const fn = data?.function_name || "";
          if (fn === "book_appointment") {
            setVoiceState("thinking", "confirm");
          } else if (fn === "list_doctors" || fn === "get_available_slots") {
            setVoiceState("thinking", "doctors");
          }
        },
        onBotStartedSpeaking: () => {
          if (attempt !== callAttemptId) return;
          const currentPhase = document.body.dataset.phase;
          const nextPhase =
            currentPhase === "booked" || currentPhase === "confirm" || currentPhase === "doctors"
              ? currentPhase
              : "understand";
          setVoiceState("speaking", nextPhase, "Priya is speaking…");
        },
        onBotStoppedSpeaking: () => {
          if (attempt !== callAttemptId) return;
          const currentPhase = document.body.dataset.phase;
          setVoiceState("listening", currentPhase === "booked" ? "booked" : "listen");
        },
        onClientUserAudioLevel: (level) => {
          if (attempt !== callAttemptId) return;
          if (!micMuted && document.body.dataset.state === "listening") {
            setAudioLevel(level);
          }
        },
        onClientBotAudioLevel: (level) => {
          if (attempt !== callAttemptId) return;
          if (document.body.dataset.state === "speaking") {
            setAudioLevel(level);
          }
        },
        onUserTranscript: (t) => {
          if (attempt === callAttemptId) handleUserTranscript(t);
        },
        onBotTranscript: (t) => {
          if (attempt === callAttemptId) addLine("bot", t.text);
        },
        onServerMessage: (m) => {
          if (attempt === callAttemptId && m && m.type === "booking_confirmed") showCard(m);
        },
        onTrackStarted: (track, participant) => {
          if (attempt !== callAttemptId) return;
          if (track.kind === "audio" && !(participant && participant.local)) {
            audioEl.srcObject = new MediaStream([track]);
            audioEl.play().catch(() => {});
          }
        },
        onDisconnected: () => {
          if (attempt !== callAttemptId) return;
          stopTimer();
          setMuteUI(false);
          const wasBooked = document.body.dataset.phase === "booked";
          setVoiceState(
            "idle",
            wasBooked ? "booked" : "ready",
            wasBooked ? "Booking successful" : "Call ended",
            "Tap below whenever you want to speak again."
          );
        },
        onError: (e) => {
          console.error("Pipecat error", e);
        },
      },
    });
    client = nextClient;

    await nextClient.startBotAndConnect({
      endpoint: "/start",
      requestData: { enableDefaultIceServers: true },
    });

    if (attempt !== callAttemptId) {
      try {
        await nextClient.disconnect();
      } catch {}
    }
  } catch (e) {
    if (attempt !== callAttemptId) return;
    console.error(e);
    stopTimer();
    setMuteUI(false);
    const isPerm = String(e).toLowerCase().includes("permission");
    const msg = isPerm
      ? "Microphone permission was blocked. Allow mic access in your browser settings and try again."
      : "Could not reach the clinic voice server. Make sure the backend server is running.";
    showError(msg);
    setVoiceState("idle", "ready", "Unable to start call", "Resolve the notice above and tap to retry.");
    try {
      await client?.disconnect();
    } catch {}
  }
}

async function endCall() {
  callAttemptId += 1;
  stopTimer();
  setMuteUI(false);
  try {
    await client?.disconnect();
  } catch {}
  client = null;
  const wasBooked = document.body.dataset.phase === "booked";
  setVoiceState(
    "idle",
    wasBooked ? "booked" : "ready",
    wasBooked ? "Booking successful" : "Ready to listen",
    "Tap below to start a new voice session."
  );
}

mainBtn.addEventListener("click", () => (active ? endCall() : startCall()));
orbTapTrigger.addEventListener("click", () => (active ? endCall() : startCall()));

muteBtn.addEventListener("click", () => {
  if (!client || !active) return;
  const nextMuted = !micMuted;
  try {
    client.enableMic(!nextMuted);
    setMuteUI(nextMuted);
  } catch (e) {
    console.error("Failed to toggle mic", e);
  }
});

initTheme();
setVoiceState("idle", "ready");
