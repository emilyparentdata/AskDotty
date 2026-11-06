// Loads the Dewey chat widget and tells it which participant is asking.
//
// This is Dewey's published snippet, written out rather than pasted in as
// minified code, so the chat only loads once a participant is signed in.
// Conversations are attributed to the participant ID (a random Firebase Auth
// UID) and a placeholder address — never the self-chosen username, which
// participants sometimes build out of their own initials or birth year.

import { DEWEY_KEY, DEWEY_EMAIL_DOMAIN } from "./config.js";

const SNIPPET_VERSION = "0.0.4";
const IDENTIFY_WAIT_MS = 5000;

// Dewey serves this file with an 8-day cache lifetime, so a fix on their
// side can take days to reach browsers (their identify shipped on
// 2026-09-16 and the plain URL still served the old build). Bumping this
// date pulls their latest through the CDN cache.
const DEWEY_SCRIPT_VERSION = "2026-09-16";
const SCRIPT_URL = (key) =>
  `https://app.askdewey.com/dewey.js/v1/${key}/dewey.min.js?v=${DEWEY_SCRIPT_VERSION}`;

function loadScript(key, options) {
  const dewey = (window.dewey = window.dewey || {});
  if (dewey.invoked) return Promise.reject(new Error("Dewey snippet included twice."));
  dewey.invoked = true;
  dewey.SNIPPET_VERSION = SNIPPET_VERSION;
  dewey.load = (k, opts) =>
    new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.type = "text/javascript";
      script.async = true;
      script.onload = resolve;
      script.onerror = () => reject(new Error("Failed to load the Dewey script."));
      script.src = SCRIPT_URL(k);
      dewey._loadOptions = opts;
      document.head.appendChild(script);
    });
  return dewey.load(key, options).then(() => dewey);
}

// The widget defines its API on window.Dewey or window.dewey once loaded.
function api() {
  return window.Dewey || window.dewey;
}

function identifyFn() {
  const fn = api()?.identify;
  return typeof fn === "function" ? fn : null;
}

// identify may be attached a moment after the script's onload fires.
async function waitForIdentify(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const fn = identifyFn();
    if (fn) return fn;
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

// Starts the chat in `targetElementId` for this participant.
export async function startBetty(participantId, targetElementId) {
  if (!DEWEY_KEY) throw new Error("DEWEY_KEY is not set.");
  const dewey = await loadScript(DEWEY_KEY, { verbose: false, targetElementId });

  // Identify before start(): Dewey queues the call until its iframe is
  // ready, and never submits a question without attribution.
  const identify = await waitForIdentify(IDENTIFY_WAIT_MS);
  if (identify) {
    identify(participantId, `${participantId}@${DEWEY_EMAIL_DOMAIN}`, {});
  } else {
    // Don't block the chat: conversations are still recorded, just not
    // linked across visits.
    console.error("Dewey.identify never appeared — conversations won't be linked.");
  }

  (api().start || dewey.start).call(dewey);
}

// Clears the identity so the next participant on a shared device starts
// clean. Safe to call when Dewey never loaded.
export function forgetParticipant() {
  try {
    window.Dewey?.resetIdentity?.();
  } catch (err) {
    console.error(err);
  }
}
