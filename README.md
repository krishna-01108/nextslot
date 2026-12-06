# NextSlot: Voice-First Clinic Appointment Booking

> Book a doctor's appointment just by talking, in Hindi, English or a mix of both.

**Track:** LLM apps
**Problem statement:** C2. Voice is the interface

---

## Demo

**Demo video:** [Watch on YouTube](https://youtube.com/shorts/qRVho4LjbuM?si=uHaCDGXuIix7x8K9)

### Screenshots
<table>
  <tr>
    <td align="center"><b>Home screen</b><br><img src="docs/screenshots/home.png" width="250" alt="Home screen"></td>
    <td align="center"><b>Live conversation</b><br><img src="docs/screenshots/conversation.png" width="250" alt="Live conversation"></td>
    <td align="center"><b>Booking confirmation</b><br><img src="docs/screenshots/booking-card.png" width="250" alt="Booking confirmation card"></td>
    <td align="center"><b>Installed on phone</b><br><img src="docs/screenshots/phone.png" width="250" alt="Installed on phone"></td>
  </tr>
</table>
---

## The problem

Most people would rather talk than type, and many do not speak English. Yet booking a clinic visit still means reading an English website, filling a form, navigating a menu, or waiting on a phone line. Patients who find these steps hard end up delaying care or depending on someone else to book for them.

## The solution

**NextSlot** is a voice-first web app where the conversation *is* the interface. The patient taps one button and talks. The app understands Hindi, English and Hinglish, finds a free slot, reads the details back for confirmation, and books the appointment. No forms, no typing, no menus.

### Features

- Voice-only booking in **Hindi, English and Hinglish**
- **Real task completion**: finds free slots, books, and cancels against a clinic database
- **Read-back confirmation**: details are repeated and the patient must say yes before anything is booked
- Understands natural dates such as "kal", "parso" and "next Monday"
- Handles corrections ("nahi nahi, Tuesday ko"), unclear speech and invalid phone numbers
- **Safety rules**: no medical advice, emergencies are directed to the nearest hospital, no invented doctors or slots
- No double booking: slot booking is atomic in the database
- Live transcript and a booking confirmation card in the UI
- Installable as a mobile app (PWA)

---

## How it works

```
Patient speaks
      │
      ▼
 Browser app (WebRTC audio)
      │
      ▼
┌───────────────── Pipecat pipeline (Python server) ─────────────────┐
│  Speech-to-text  ──►  Gemini LLM + tools  ──►  Text-to-speech      │
│     (Sarvam)                 │                    (Sarvam)         │
│                              ▼                                     │
│                   Booking tools  ◄──►  SQLite clinic database      │
└────────────────────────────────────────────────────────────────────┘
      │
      ▼
Patient hears the reply (and sees a confirmation card)
```

1. The browser streams microphone audio to the server over WebRTC.
2. **Sarvam** speech-to-text transcribes Hindi, English or mixed speech and detects when the user stops speaking.
3. **Gemini** decides what to say next and calls booking tools when needed.
4. The tools read and write the SQLite database. The model can only offer doctors and times that the tools return.
5. **Sarvam** text-to-speech speaks the reply. The patient can interrupt at any time.
6. After a successful booking, a confirmation card is shown in the app.

### Tools available to the AI agent

| Tool | Purpose |
|---|---|
| `list_doctors` | List doctors, optionally by speciality |
| `get_available_slots` | Free times for a doctor on a date |
| `book_appointment` | Book a slot (atomic, returns an appointment ID) |
| `cancel_appointment` | Cancel using appointment ID and phone number |

---

## Tech stack

| Layer | Technology |
|---|---|
| Voice pipeline | [Pipecat](https://github.com/pipecat-ai/pipecat) with SmallWebRTC transport |
| Speech-to-text and text-to-speech | [Sarvam AI](https://www.sarvam.ai/) |
| LLM | Google Gemini (via Google AI Studio API) |
| Database | SQLite |
| Front end | Vanilla JavaScript, Vite, Pipecat JS client |
| App packaging | Progressive Web App (installable) |

---

## Project structure

```
nextslot/
├── server/
│   ├── bot.py            # Pipecat pipeline, system prompt, tool registration
│   ├── tools.py          # Booking, cancelling and slot-search functions
│   ├── db.py             # SQLite connection and table creation
│   ├── seed.py           # Creates sample doctors and two weeks of slots
│   ├── .env              # API keys (not committed)
│   └── clinic.db         # Created by seed.py (not committed)
├── client/
│   ├── index.html
│   ├── vite.config.js
│   ├── src/
│   │   ├── main.js       # Voice client and UI logic
│   │   └── style.css
│   └── public/
│       ├── manifest.json # PWA manifest
│       ├── icon-192.png
│       └── icon-512.png
├── docs/
│   └── screenshots/      # Images used in this README
└── README.md
```

---

## Getting started

### Prerequisites

- **Python 3.12** (3.10+ should work; very new versions may have library compatibility issues)
- **Node.js 18+** and npm
- A **Google AI Studio** API key (Gemini): <https://aistudio.google.com/>
- A **Sarvam AI** API key: <https://www.sarvam.ai/>
- A modern browser (Chrome recommended) with a microphone

### 1. Clone the repository

```bash
git clone https://github.com/krishna-01108/nextslot.git
cd nextslot
```

### 2. Set up the server

**Windows (PowerShell)**

```powershell
cd server
py -3.12 -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install "pipecat-ai[google,sarvam,webrtc,runner]" python-dotenv loguru
```

**macOS / Linux**

```bash
cd server
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install "pipecat-ai[google,sarvam,webrtc,runner]" python-dotenv loguru
```

> If PowerShell blocks activation, run once: `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`

### 3. Add your API keys

Create `server/.env`:

```env
GOOGLE_API_KEY=your_google_ai_studio_key
SARVAM_API_KEY=your_sarvam_key
GEMINI_MODEL=gemini-3.5-flash-lite
```

| Variable | Description |
|---|---|
| `GOOGLE_API_KEY` | Gemini API key from Google AI Studio |
| `SARVAM_API_KEY` | Sarvam AI key used for speech-to-text and text-to-speech |
| `GEMINI_MODEL` | Gemini model ID. Pick a fast model with a good free-tier quota; check the current IDs and limits in AI Studio |

### 4. Create the sample database

```bash
python seed.py
```

This creates `clinic.db` with three doctors and two weeks of free slots (closed on Sundays). Run it again any time to reset the data.

### 5. Start the server

```bash
python bot.py
```

The Pipecat server starts on <http://localhost:7860>.

### 6. Start the app (new terminal, no virtual environment needed)

```bash
cd client
npm install
npm run dev
```

Open <http://localhost:5173>, tap **Start talking**, allow the microphone, and try:

- *"Mujhe kal skin doctor ko dikhana hai"*
- *"Book a general physician for Monday evening"*
- *"Mujhe apna appointment cancel karna hai"*

---

## Using it on a phone

Browsers only allow the microphone on **HTTPS** pages (or `localhost`), so a plain `http://<laptop-ip>:5173` address will not work for voice.

**Quick test on Android Chrome**

1. Put the phone and laptop on the same network (a phone hotspot works well).
2. On the phone, open `chrome://flags`, enable **Insecure origins treated as secure**, add `http://<laptop-ip>:5173`, and relaunch Chrome.
3. Open `http://<laptop-ip>:5173`.

> The audio travels directly between the phone and the laptop (WebRTC). It is most reliable when both are on the same network. On mobile data a TURN server may be needed.

---

## Safety and trust design

- **Confirm before acting:** the agent reads back doctor, date, time, name and phone number digit by digit, and books only after a clear "yes".
- **No invented data:** the agent may only mention doctors, times and booking IDs that came from a tool result.
- **No medical advice:** symptoms are used only to suggest the right speciality. Emergencies are directed to the nearest hospital or 112.
- **Validated input:** phone numbers must be 10 digits; invalid or unclear details are asked again, never guessed.
- **Safe cancellation:** cancelling needs both the appointment ID and the phone number.
- **Race-safe booking:** a slot is claimed with an atomic database update, so two callers cannot book the same slot.
- **Honest failure:** if a tool fails or a slot is taken, the agent says so and offers alternatives.
- Demo data is fictional; do not use real patient data with this prototype.

---

## Tested scenarios

| Scenario | Expected behaviour |
|---|---|
| Hindi booking, end to end | Slot booked, ID given |
| English booking | Replies in English |
| Hinglish with a mid-call correction | Updates and reads back again |
| Phone number with the wrong length | Asks the caller to repeat |
| Full slot or Sunday | Offers the nearest alternatives |
| Cancellation with a wrong phone number | Politely refuses |
| Medical question or emergency | No advice; points to a hospital |
| Non-existent doctor | Says it is not available, does not invent one |

---

## Limitations and future work

- Prototype with a fictional clinic and sample data; no real clinic system integration
- Runs from a laptop; a production version needs hosting with a TURN server for reliable mobile audio
- Real phone-number (telephony) support via a provider such as Twilio or Exotel
- More Indian languages (Tamil, Bengali, Marathi and others) through Sarvam
- SMS or WhatsApp booking confirmations and reminders
- Human hand-off or callback when the agent cannot help
- Authentication and encrypted storage for real patient data

---

