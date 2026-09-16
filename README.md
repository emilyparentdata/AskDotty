# Dotty — Study Website

A small, warm, mobile-first front end for the Dotty chatbot study. Participants
enroll with a study code, pick a PII-free username and a 6-digit PIN, and land
in a chat page where the Dotty chatbot is embedded. No real emails and no
personal information.

## How identity works

- **Enrollment code** (`DOTTY-XXXX-XXXX`) — handed out at study enrollment.
  The first time, it's used to create the login. After that it's the recovery
  key: entering it shows the username and lets the participant set a new PIN.
- **Username + 6-digit PIN** — the everyday login. Usernames are screened
  against common first names; PINs that are simple patterns (123456, 111111,
  121212, ...) are rejected.
- **Participant ID** — the Firebase Auth UID created at signup. This is the
  stable, random identifier for matching conversations across sessions and
  the one to pass to Dewey (not the self-chosen username).
- Under the hood each login is a Firebase Auth email/password account with the
  email `<username>@login.askdotty.org` (never a real inbox) and the PIN as the
  password. Firebase stores it hashed, throttles repeated wrong guesses, and
  keeps participants signed in on their device until they sign out.

Data lives in Firestore: `codes` (with the claiming participant and username),
`participants/{uid}`, and a `participants/{uid}/sessions` visit log for the
study. Security rules (`firestore.rules`) block listing, limit participant
records to their owner, and only allow a code to be claimed by the account
whose username it records — checked by `scripts/test-rules.js`.

PIN resets run server-side in a Cloud Function (`functions/index.js`,
`resetPin`), since a browser can't change a password it doesn't know.

## One-time setup

1. **Create a Firebase project** at https://console.firebase.google.com
   (free Spark plan is fine). In the project:
   - Build → **Firestore Database** → Create database (production mode)
   - Build → **Authentication** → Sign-in method → enable **Email/Password**
     (leave "Email link" off). Anonymous sign-in is no longer used.
   - Project settings → Your apps → **Add a web app** → copy the `firebaseConfig`
2. **Paste the config** into `public/js/config.js` (replacing the demo values).
3. Put your project ID in `.firebaserc` (replacing `YOUR-FIREBASE-PROJECT-ID`).
4. PIN reset needs Cloud Functions, which requires the **Blaze** (pay-as-you-go)
   plan. At study scale the cost should be zero, but a billing account must be
   attached. Without it, everything else works and the reset screen tells
   participants to contact the study team.
5. Install the Firebase CLI if needed: `npm install -g firebase-tools`,
   then `firebase login`.

## Configure the chatbot

In `public/js/config.js`:

- `DEWEY_KEY` — Dewey's public embed key. `public/js/dewey.js` loads their
  widget into the chat page once the participant is signed in (their snippet,
  written out so it only runs after login).
- `DEWEY_EMAIL_DOMAIN` — the domain for the placeholder address Dewey is
  identified with: `<participantId>@participants.askdotty.org`. It is never a
  real inbox, and the ID is the random Firebase Auth UID, never the username.

**Open with Dewey (2026-09-16):** Scott's instructions say to call
`window.Dewey.identify(participantId, email, {})`, but the script their key
serves defines neither `window.Dewey` nor any `identify` (the file contains no
such string in any casing) — only `window.dewey` with `setContext`,
`clearContext`, `start`, and a `userToken` option that becomes
`user_access_token` on the iframe URL. Asked whether a newer script version is
needed or whether the key has to be enabled for it. The chat loads and works;
conversations just aren't linked across visits yet. `startDotty()` watches for
`identify` under either capitalization and calls it as soon as it exists, so
this may need no code change once Dewey ships it.

Scott confirmed (2026-09-16) that identify never loads past conversations — it
only tags the new one — so a participant can't see someone else's history on a
shared device, and nothing needs clearing at sign-out.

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

Deploys the site, the Firestore security rules, and the `resetPin` function
(run `cd functions && npm install` first). The site is served at
`https://<project-id>.web.app` (custom domains can be added in Hosting settings).

## Local development / testing

Requires Java (for the Firestore emulator).

```
cd functions && npm install && cd ..
firebase emulators:start --only "auth,firestore,functions,hosting"
cd scripts && npm install
node generate-codes.js 5 --emulator   # seed test codes
node test-rules.js                    # security rules tests
```

Open http://127.0.0.1:5000 — the site auto-connects to the emulators when
served from localhost. Emulator data is discarded on shutdown. (Use the
`.firebaserc` project, not a `demo-` one, or the site's PIN-reset call won't
reach the emulated function.)

## File map

```
public/
  index.html      sign in, first-time signup, PIN reset
  chat.html       chat page (Dewey embed)
  css/style.css   warm/clean theme, mobile-first
  js/config.js    ← the only file you should need to edit
  js/auth.js      login, enrollment, PIN reset, PIN + username screening
  js/app.js       login page wiring
  js/chat.js      chat page wiring
  js/dewey.js     loads the Dewey widget + identifies the participant
firestore.rules   security rules (deny-by-default)
functions/index.js          resetPin Cloud Function
scripts/generate-codes.js   code batch generator + CSV export
scripts/test-rules.js       security rules tests (needs the emulator)
```

## Study notes

- The footer on the login page has placeholder text for study/IRB contact
  information — edit it in `public/index.html`.
- Whoever holds a study card can reset that account's PIN, so the card is the
  root credential — participants should keep it private.
- Accounts from the first draft (username-only login) won't work with this
  version; clear the test data in Firestore before launch.
