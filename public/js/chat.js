// Wiring for chat.html — session guard, chat embed, visit logging.

import { loadSession, signOut, recordVisit } from "./auth.js";
import { startBetty, forgetParticipant } from "./dewey.js";

const session = await loadSession().catch(() => null);

if (!session) {
  // Not signed in, or signed in without a claimed study code.
  await signOut().catch(() => {});
  location.replace("/");
} else {
  document.getElementById("chat-username").textContent = session.username;

  const frame = document.getElementById("dewey--frame");
  const placeholder = document.getElementById("chat-placeholder");

  document.getElementById("signout-btn").addEventListener("click", async () => {
    forgetParticipant();
    await signOut();
    location.replace("/");
  });

  // Log the visit for the study (never blocks the participant).
  recordVisit(session.participantId);

  frame.hidden = false;
  try {
    await startBetty(session.participantId, frame.id);
  } catch (err) {
    console.error(err);
    frame.hidden = true;
    document.getElementById("placeholder-title").textContent = "Betty isn't available right now";
    document.getElementById("placeholder-note").textContent =
      "Please check your internet connection and try again in a moment.";
    placeholder.hidden = false;
  }
}
