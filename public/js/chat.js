// Wiring for chat.html — session guard, iframe embed, visit logging.

import { getSession, clearSession, recordVisit } from "./auth.js";
import { CHATBOT_URL, PASS_PARTICIPANT_ID } from "./config.js";

const session = getSession();
if (!session) {
  location.replace("/");
} else {
  document.getElementById("chat-username").textContent = session.username;

  const frame = document.getElementById("chat-frame");
  const placeholder = document.getElementById("chat-placeholder");

  if (CHATBOT_URL) {
    let url = CHATBOT_URL;
    if (PASS_PARTICIPANT_ID) {
      url +=
        (url.includes("?") ? "&" : "?") +
        "participant=" +
        encodeURIComponent(session.participantId);
    }
    frame.src = url;
    frame.hidden = false;
  } else {
    placeholder.hidden = false;
  }

  // Log the visit for the study (never blocks the participant).
  recordVisit(session.participantId);

  document.getElementById("signout-btn").addEventListener("click", () => {
    clearSession();
    location.replace("/");
  });
}
