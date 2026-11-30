# Voice Basket

Voice Basket is a one-page English and Tamil voice assistant for shopping and one-time reminders. It saves your list, language, and reminders in this browser. It has no sign-in or database.

## Run locally

```sh
git clone https://github.com/Asrith15/Kural-Thunai.git
cd Kural-Thunai
docker compose up --build
```

Open [http://localhost:3000](http://localhost:3000). No environment file or API keys are required. With Node.js 22 or newer you can also run `npm start` and `npm test`.

## Try the voice demo

Open the page on localhost or HTTPS. Tap the microphone and allow access. When Sarvam is enabled, the level meter reacts to your voice. Tap **Stop microphone** to send your recording, or pause after speaking for automatic submission. The mic reopens after spoken follow-up questions. Open **Voice diagnostics** to see the last transcript, recording duration, and failure stage.

Without a Sarvam key, the page uses browser speech recognition and speech synthesis where available. Install a Tamil device voice if your browser does not already provide one. The same commands work in the text box.

| Step | Say |
| --- | --- |
| Switch to Tamil | “Switch to Tamil” |
| Add two packets of milk | “இரண்டு பால் பாக்கெட் சேர்க்கவும்” |
| Answer the price question | “முப்பது ரூபாய்” |
| Change the quantity from two to three | “மூன்று பாக்கெட்டாக மாற்று” |
| Read the ₹90 total | “மொத்தம் எவ்வளவு?” |
| Start a water reminder | “தண்ணீர் குடிக்க நினைவூட்டு” |
| Answer the time question | “ஒரு நிமிடம் கழித்து” |
| Acknowledge the reminder after it sounds | “அலாரத்தை நிறுத்து” |
| Switch back to English | “ஆங்கிலத்தில் பேசு” |

After acknowledging the alarm, refresh and check that the ₹90 total and acknowledged status remain. You can also try the one-minute water reminder button.

Other commands include “Add two packets of milk at 30 rupees each,” “Change the milk price to 35 each,” “Remove rice,” and “How much altogether?” For reminders, try “Remind me to take my evening medicine tomorrow at 8 p.m.,” “Move it to tomorrow at 9 a.m.,” “List reminders,” or “Cancel the water reminder.”

Keep the site open for alarms. The browser can delay background timers, suspend a tab, or block playback until you interact with the page. Missed reminders are shown when you return. Times use the device's local time zone. Browser storage is specific to the device, profile, and site URL.

## Provider keys and HTTPS hosting

Add these values to a local `.env` file or to the deployment's server-side environment variables. Restart the server after changing them. Docker Compose passes the values to the server when it starts.

```dotenv
SARVAM_API_KEY=
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
```

The mode shown on the page identifies Sarvam or browser voice and whether Gemini is enabled. Sarvam receives the current recording for transcription and reply text for synthesis. Gemini receives the transcript, recent turns, and relevant shopping or reminder context. The app validates tool actions and calculates totals locally. Voice diagnostics are kept in the tab, and the app server does not store recordings or expose keys.

For external hosting, deploy the included Dockerfile on a container host with HTTPS. The server binds to `0.0.0.0` and reads `PORT`, defaulting to 3000. Open the HTTPS URL directly and verify the Tamil and English flows with a real microphone. If permission was denied, allow the microphone in site settings and tap **Retry microphone**.
