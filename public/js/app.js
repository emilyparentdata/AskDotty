// Wiring for index.html — login and first-time username creation.

import {
  getSession,
  loginWithCodeOrUsername,
  createAccount,
  validateUsername,
  suggestUsername,
} from "./auth.js";

const stepLoading = document.getElementById("step-loading");
const stepLogin = document.getElementById("step-login");
const stepUsername = document.getElementById("step-username");

const loginForm = document.getElementById("login-form");
const loginInput = document.getElementById("login-input");
const loginError = document.getElementById("login-error");
const loginBtn = document.getElementById("login-btn");

const usernameForm = document.getElementById("username-form");
const usernameInput = document.getElementById("username-input");
const usernameError = document.getElementById("username-error");
const usernameBtn = document.getElementById("username-btn");
const suggestBtn = document.getElementById("suggest-btn");

let pendingCode = null; // set when a valid unclaimed code is entered

// Already signed in? Straight to the chat.
if (getSession()) {
  location.replace("/chat.html");
} else {
  show(stepLogin);
  loginInput.focus();
}

function show(section) {
  for (const s of [stepLoading, stepLogin, stepUsername]) {
    s.hidden = s !== section;
  }
}

function setError(el, message) {
  el.textContent = message || "";
  el.hidden = !message;
}

function setBusy(btn, busy, busyLabel) {
  btn.disabled = busy;
  btn.querySelector(".btn-label").textContent = busy
    ? busyLabel
    : btn.dataset.label || btn.querySelector(".btn-label").textContent;
}

loginBtn.dataset.label = loginBtn.querySelector(".btn-label").textContent;
usernameBtn.dataset.label = usernameBtn.querySelector(".btn-label").textContent;

// ---------- Step 1: code or username ----------

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  setError(loginError, "");
  const value = loginInput.value.trim();
  if (!value) {
    setError(loginError, "Please enter your code or username.");
    return;
  }

  setBusy(loginBtn, true, "One moment…");
  try {
    const result = await loginWithCodeOrUsername(value);
    if (result.type === "ok") {
      location.replace("/chat.html");
      return;
    }
    if (result.type === "new-code") {
      pendingCode = result.code;
      show(stepUsername);
      usernameInput.focus();
      return;
    }
    setError(
      loginError,
      "Hmm, we don't recognize that. Double-check your code or username and try again."
    );
  } catch (err) {
    console.error(err);
    setError(
      loginError,
      "We couldn't connect just now. Please check your internet and try again."
    );
  } finally {
    setBusy(loginBtn, false);
  }
});

// ---------- Step 2: create a username ----------

suggestBtn.addEventListener("click", () => {
  usernameInput.value = suggestUsername();
  setError(usernameError, "");
  usernameInput.focus();
});

usernameForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  setError(usernameError, "");

  const check = validateUsername(usernameInput.value);
  if (!check.ok) {
    setError(usernameError, check.reason);
    return;
  }

  setBusy(usernameBtn, true, "Setting things up…");
  try {
    await createAccount(pendingCode, usernameInput.value);
    location.replace("/chat.html");
  } catch (err) {
    console.error(err);
    if (err.dotty === "username-taken") {
      setError(
        usernameError,
        "Someone already picked that one! Try adding a number, or tap the suggestion button."
      );
    } else {
      setError(
        usernameError,
        "Something went wrong on our end. Please try again in a moment."
      );
    }
    setBusy(usernameBtn, false);
  }
});
