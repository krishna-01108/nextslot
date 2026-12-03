import "./style.css";
import { PipecatClient } from "@pipecat-ai/client-js";
import { SmallWebRTCTransport } from "@pipecat-ai/small-webrtc-transport";

const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const btn = $("main-btn");
const logEl = $("log");
const card = $("card");
const audioEl = $("bot-audio");

let client = null;
let active = false;

function setState(state, text) {
  document.body.dataset.state = state;
  statusEl.textContent = text;
  active = state !== "idle";
  btn.textContent = active ? "End call" : "बात शुरू करें · Start talking";
}

function addLine(role, text) {
  if (!text || !text.trim()) return;
  const div = document.createElement("div");
  div.className = `line ${role}`;
  div.textContent = text;
  logEl.appendChild(div);
  logEl.scrollTop = logEl.scrollHeight;
}

function showCard(d) {
  const day = new Date(d.date + "T00:00:00").toLocaleDateString("en-IN", {
    weekday: "long", day: "numeric", month: "long",
  });
  card.hidden = false;
  card.innerHTML = `
    <h2>✓ Appointment confirmed</h2>
    <dl>
      <dt>Doctor</dt><dd>${d.doctor}</dd>
      <dt>Date</dt><dd>${day}</dd>
      <dt>Time</dt><dd>${d.time}</dd>
      <dt>Booking ID</dt><dd class="big">${d.appointment_id}</dd>
    </dl>
    <p>Keep this ID to cancel or change your appointment.</p>`;
}

async function startCall() {
  card.hidden = true;
  logEl.innerHTML = "";
  setState("connecting", "Connecting…");
  try {
    client = new PipecatClient({
      transport: new SmallWebRTCTransport(),
      enableMic: true,
      enableCam: false,
      callbacks: {
        onBotReady: () => setState("listening", "Listening… बोलिए"),
        onUserStartedSpeaking: () => setState("listening", "Listening… बोलिए"),
        onUserStoppedSpeaking: () => setState("thinking", "Thinking…"),
        onBotStartedSpeaking: () => setState("speaking", "Speaking…"),
        onBotStoppedSpeaking: () => setState("listening", "Listening… बोलिए"),
        onUserTranscript: (t) => { if (t.final) addLine("user", t.text); },
        onBotTranscript: (t) => addLine("bot", t.text),
        onServerMessage: (m) => { if (m && m.type === "booking_confirmed") showCard(m); },
        onTrackStarted: (track, participant) => {
          if (track.kind === "audio" && !(participant && participant.local)) {
            audioEl.srcObject = new MediaStream([track]);
            audioEl.play().catch(() => {});
          }
        },
        onDisconnected: () => setState("idle", "Call ended. Tap to talk again."),
        onError: (e) => console.error("Pipecat error", e),
      },
    });
    await client.startBotAndConnect({
      endpoint: "/start",
      requestData: { enableDefaultIceServers: true },
    });
  } catch (e) {
    console.error(e);
    const msg = String(e).toLowerCase().includes("permission")
      ? "Microphone is blocked. Allow mic access in the browser and try again."
      : "Could not connect. Is the server running?";
    setState("idle", msg);
    try { await client?.disconnect(); } catch {}
  }
}

async function endCall() {
  try { await client?.disconnect(); } catch {}
  setState("idle", "Call ended. Tap to talk again.");
}

btn.addEventListener("click", () => (active ? endCall() : startCall()));