# Dotty — Study Website

A small, warm, mobile-first front end for the Dotty chatbot study. Participants
enroll with a study code, pick a PII-free username, and land in a chat page
where the Dotty chatbot is embedded via iframe. No emails, no passwords, no
personal information.

## How identity works

- **Enrollment code** (`DOTTY-XXXX-XXXX`) — handed out at study enrollment.
  Entering it the first time creates the account; it always works as a login.
- **Participant ID** — a random ID created when the code is claimed. This is
  the stable identifier for matching questions across sessions. It can
  optionally be passed to the chatbot iframe (see `PASS_PARTICIPANT_ID`).
- **Username** — a self-chosen nickname (screened against real names/emails)
  used as the everyday login.
- Sessions are stored in `localStorage` + a 400-day cookie, so participants
  stay signed in. The site is also installable ("Add to Home Screen").

Data lives in Firestore: `codes`, `participants`, `usernames`, and a
`participants/{id}/sessions` visit log for the study. Security rules
(`firestore.rules`) block listing/enumeration and all writes except the
narrow enroll/claim path — verified by automated tests against the emulator.

## One-time setup

1. **Create a Firebase project** at https://console.firebase.google.com
   (free Spark plan is fine). In the project:
   - Build → **Firestore Database** → Create database (production mode)
   - Build → **Authentication** → Sign-in method → enable **Anonymous**
   - Project settings → Your apps → **Add a web app** → copy the `firebaseConfig`
2. **Paste the config** into `public/js/config.js` (replacing the demo values).
3. Put your project ID in `.firebaserc` (replacing `YOUR-FIREBASE-PROJECT-ID`).
4. Install the Firebase CLI if needed: `npm install -g firebase-tools`,
   then `firebase login`.

## Configure the chatbot

In `public/js/config.js`:

- `CHATBOT_URL` — the iframe embed URL for the chatbot. Until it's set, the
  chat page shows a friendly "almost ready" placeholder.
- `PASS_PARTICIPANT_ID` — set `true` if the chatbot platform accepts a
  participant identifier; it will be appended as `?participant=<id>`.

Note: the chatbot platform must allow embedding on your domain (no blocking
`X-Frame-Options` / `frame-ancestors`). If the iframe comes up blank on the
deployed site, ask the vendor to allowlist your Firebase Hosting domain.

## Generate enrollment codes

```
cd scripts
npm install
# one time: download a service account key
#   Firebase Console → Project settings → Service accounts → Generate new private key
#   save as ~/.secrets/askdotty-service-account.json  (outside the repo — keep it private)
node generate-codes.js 100
```

This seeds 100 unclaimed codes into Firestore and writes `codes-<date>.csv`
for the study team.

## Deploy

```
firebase deploy
```

Deploys both the site and the Firestore security rules. The site is served at
`https://<project-id>.web.app` (custom domains can be added in Hosting settings).

## Local development / testing

Requires Java (for the Firestore emulator).

```
firebase emulators:start --project demo-dotty --only "auth,firestore,hosting"
cd scripts && node generate-codes.js 5 --emulator   # seed test codes
```

Open http://127.0.0.1:5000 — the site auto-connects to the emulators when
served from localhost, and the demo config values work there without a real
Firebase project. Emulator data is discarded on shutdown.

## File map

```
public/
  index.html      login + first-time username creation
  chat.html       chat page (iframe embed)
  css/style.css   warm/clean theme, mobile-first
  js/config.js    ← the only file you should need to edit
  js/auth.js      login, enrollment, session, PII screening
  js/app.js       login page wiring
  js/chat.js      chat page wiring
firestore.rules   security rules (deny-by-default)
scripts/generate-codes.js   code batch generator + CSV export
```

## Study notes

- The footer on the login page has placeholder text for study/IRB contact
  information — edit it in `public/index.html`.
- Username-only login means anyone who knows a username could sign in as that
  participant. This was accepted as a low risk (no PII stored, self-chosen
  non-name usernames) in exchange for minimal friction for patients.
