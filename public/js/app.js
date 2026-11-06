// Wiring for index.html — sign in, first-time signup, and PIN reset.

import {
  loadSession,
  signIn,
  lookupCode,
  normalizeCode,
  createAccount,
  resetPinWithCode,
  validateUsername,
  validatePin,
  suggestUsername,
} from "./auth.js";

const $ = (id) => document.getElementById(id);

const steps = ["step-loading", "step-login", "step-code", "step-signup", "step-reset"].map($);

let pendingCode = null; // the card code being used for signup or reset

function show(section, focusEl) {
  for (const s of steps) s.hidden = s !== section;
  if (focusEl) focusEl.focus();
}

function setError(el, message) {
  el.textContent = message || "";
  el.hidden = !message;
}

function setBusy(btn, busy, busyLabel) {
  const label = btn.querySelector(".btn-label");
  btn.dataset.label = btn.dataset.label || label.textContent;
  btn.disabled = busy;
  label.textContent = busy ? busyLabel : btn.dataset.label;
}

function goToChat() {
  location.replace("/chat.html");
}

// Friendly message for errors thrown by auth.js.
function messageFor(err, fallback) {
  switch (err && err.betsy) {
    case "bad-login":
      return "That username and PIN don't match. Please try again.";
    case "too-many":
      return "Too many tries. Please wait a few minutes and try again.";
    case "network":
      return "We couldn't connect just now. Please check your internet and try again.";
    case "username-taken":
      return "Someone already picked that username! Try adding a number, or tap the suggestion button.";
    case "reset-failed":
      return "We couldn't reset your PIN just now. Please try again, or contact the study team.";
    default:
      console.error(err);
      return fallback;
  }
}

function checkPins(pinInput, confirmInput) {
  const check = validatePin(pinInput.value);
  if (!check.ok) return check.reason;
  if (pinInput.value !== confirmInput.value) return "Those PINs don't match. Please type them again.";
  return null;
}

// Already signed in? Straight to the chat.
loadSession()
  .then((session) => (session ? goToChat() : show($("step-login"), $("login-username"))))
  .catch(() => show($("step-login"), $("login-username")));

document.querySelectorAll(".back-btn").forEach((btn) =>
  btn.addEventListener("click", () => show($("step-login"), $("login-username")))
);
for (const id of ["to-code-btn", "forgot-btn"]) {
  $(id).addEventListener("click", () => show($("step-code"), $("code-input")));
}

// ---------- Sign in: username + PIN ----------

$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errorEl = $("login-error");
  setError(errorEl, "");
  const username = $("login-username").value.trim();
  const pin = $("login-pin").value.trim();

  // Someone typed their card code into the username box.
  if (normalizeCode(username)) {
    $("code-input").value = username;
    show($("step-code"), $("code-input"));
    return;
  }
  if (!username || !pin) {
    setError(errorEl, "Please enter your username and PIN.");
    return;
  }

  setBusy($("login-btn"), true, "One moment…");
  try {
    await signIn(username, pin);
    goToChat();
  } catch (err) {
    setError(errorEl, messageFor(err, "Something went wrong. Please try again."));
    setBusy($("login-btn"), false);
  }
});

// ---------- Card code ----------

$("code-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errorEl = $("code-error");
  setError(errorEl, "");

  setBusy($("code-btn"), true, "One moment…");
  try {
    const result = await lookupCode($("code-input").value);
    if (!result) {
      setError(errorEl, "Hmm, we don't recognize that code. Please double-check it and try again.");
    } else if (result.status === "unclaimed") {
      pendingCode = result.code;
      show($("step-signup"), $("signup-username"));
    } else {
      pendingCode = result.code;
      $("reset-username").textContent = result.username;
      $("reset-username-field").value = result.username;
      show($("step-reset"), $("reset-pin"));
    }
  } catch (err) {
    setError(errorEl, messageFor(err, "We couldn't connect just now. Please check your internet and try again."));
  } finally {
    setBusy($("code-btn"), false);
  }
});

// ---------- First visit: username + PIN ----------

$("suggest-btn").addEventListener("click", () => {
  $("signup-username").value = suggestUsername();
  setError($("signup-error"), "");
  $("signup-pin").focus();
});

$("signup-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errorEl = $("signup-error");
  setError(errorEl, "");

  const check = validateUsername($("signup-username").value);
  if (!check.ok) {
    setError(errorEl, check.reason);
    return;
  }
  const pinProblem = checkPins($("signup-pin"), $("signup-pin2"));
  if (pinProblem) {
    setError(errorEl, pinProblem);
    return;
  }

  setBusy($("signup-btn"), true, "Setting things up…");
  try {
    await createAccount(pendingCode, $("signup-username").value, $("signup-pin").value);
    goToChat();
  } catch (err) {
    setError(errorEl, messageFor(err, "Something went wrong on our end. Please try again in a moment."));
    setBusy($("signup-btn"), false);
  }
});

// ---------- Returning with a card code: new PIN ----------

$("reset-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errorEl = $("reset-error");
  setError(errorEl, "");

  const pinProblem = checkPins($("reset-pin"), $("reset-pin2"));
  if (pinProblem) {
    setError(errorEl, pinProblem);
    return;
  }

  setBusy($("reset-btn"), true, "Saving…");
  try {
    await resetPinWithCode(pendingCode, $("reset-pin").value);
    goToChat();
  } catch (err) {
    setError(errorEl, messageFor(err, "Something went wrong on our end. Please try again in a moment."));
    setBusy($("reset-btn"), false);
  }
});
