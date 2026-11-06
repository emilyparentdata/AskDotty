# Betsy — Study Website

A small, warm, mobile-first front end for the Betsy chatbot study. Participants
enroll with a study code, pick a PII-free username and a 6-digit PIN, and land
in a chat page where the Betsy chatbot is embedded. No real emails and no
personal information.

## How identity works

- **Enrollment code** (`BETSY-XXXX-XXXX`) — handed out at study enrollment.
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

## Naming

The study was renamed from Dotty to Betsy in November 2026 (briefly
Betty, for a day; askbetty.web.app now redirects to askbetsy.web.app). Everything a
participant sees says Betsy, including the study codes (`BETSY-XXXX-XXXX`),
and the site is served at https://askbetsy.web.app. A few internal
identifiers still say "dotty" on purpose, because renaming them would break
existing data or setup, and no participant ever sees them:

- the Firebase project ID `askdotty-ddf49` (Firebase can't rename projects)
- `login.askdotty.org` — the hidden login "email" domain (renaming orphans
  every existing login)
- `participants.askdotty.org` — the placeholder email domain sent to Dewey
  (renaming splits each participant's conversations in Dewey's records)
- the `dotty_session_v1` key that `auth.js` clears from old browsers
- your local key file `~/.secrets/askdotty-service-account.json`

`firebase.json` deploys the same pages to both askbetsy.web.app and the old
askdotty-ddf49.web.app. Dewey only serves the chat on origins in its
`identity_origins` allowlist, and until askbetsy.web.app is added the chat
fails there, so the old address stays fully working in the meantime. Once
Dewey confirms, switch the `askdotty-ddf49` entry to a redirect:

```json
"redirects": [{ "source": "/:path*",
                "destination": "https://askbetsy.web.app/:path*", "type": 302 }]
```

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

**Open with Dewey (2026-09-16):** Dewey shipped `window.Dewey.identify`, and
the page calls it with the participant ID before `start()`. Their chat then
refuses the session — "Chat could not verify your session" — because our
origin isn't in Dewey's `identity_origins` allowlist. **Until Dewey allowlists
our origins the chat will not work**, since their SDK never falls back to an
unattributed session. Asked Scott to add the Firebase Hosting domains,
askbetsy.org, and localhost for testing.

Note their script is served with an 8-day cache lifetime, so a fix on Dewey's
side can take days to reach browsers: `DEWEY_SCRIPT_VERSION` in
`public/js/dewey.js` is a cache-buster to pull their latest.

On sign-out the page calls `Dewey.resetIdentity()` so a shared device starts
clean for the next participant. Scott confirmed identify never loads past
conversations, so history can't leak between participants either way.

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
scripts/reset-accounts.js   releases enrolled accounts + frees their codes
```

## Study notes

- The footer on the login page has placeholder text for study/IRB contact
  information — edit it in `public/index.html`.
- Whoever holds a study card can reset that account's PIN, so the card is the
  root credential — participants should keep it private.
- Test accounts: `node reset-accounts.js --all-claimed` lists what it would
  delete and changes nothing; add `--confirm` to apply. It deletes the
  participant record, its visit log and the login, and returns the code to
  unclaimed so the card can be reused. Accounts from the first draft
  (username-only, no login behind them) were cleared this way on 2026-09-16.
