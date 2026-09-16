// Loads the Dewey chat widget and tells it which participant is asking.
//
// This is Dewey's published snippet, written out rather than pasted in as
// minified code, so the chat only loads once a participant is signed in.
// Conversations are attributed to the participant ID (a random Firebase Auth
// UID) and a placeholder address — never the self-chosen username, which
// participants sometimes build out of their own initials or birth year.

import { DEWEY_KEY, DEWEY_EMAIL_DOMAIN } from "./config.js";

const SNIPPET_VERSION = "0.0.4";
const SCRIPT_URL = (key) => `https://app.askdewey.com/dewey.js/v1/${key}/dewey.min.js`;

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

// The widget defines its API on window.Dewey (or window.dewey) once loaded.
function api() {
  return window.Dewey || window.dewey;
}

// identify may be attached a moment after the script's onload fires.
async function waitForIdentify(timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (typeof api()?.identify === "function") return api().identify;
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
}

// Starts the chat in `targetElementId` for this participant.
export async function startDotty(participantId, targetElementId) {
  if (!DEWEY_KEY) throw new Error("DEWEY_KEY is not set.");
  const dewey = await loadScript(DEWEY_KEY, { verbose: false, targetElementId });

  const identify = await waitForIdentify();
  const email = `${participantId}@${DEWEY_EMAIL_DOMAIN}`;
  if (identify) {
    identify.call(api(), participantId, email, {});
  } else {
    // Don't block the chat: without it, conversations are still recorded,
    // just not linked across visits.
    console.error("Dewey.identify never appeared — conversations won't be linked.");
  }

  (api().start || dewey.start).call(api());
}
