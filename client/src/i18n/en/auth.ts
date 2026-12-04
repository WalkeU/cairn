// Login and first-run setup screens.
export const auth = {
  tagline: "Trail markers for all your repos.",
  language: "Language",
  show: "Show",
  hide: "Hide",
  username: "Username",
  password: "Password",

  // LoginScreen
  sessionExpired: "Your session has expired. Please sign in again.",
  signIn: "Sign in",
  signingIn: "Signing in…",

  // SetupScreen
  setupSubtitle: "First run: create your account.",
  setupCode: "Setup code",
  setupCodeHint: "The server prints it to its log at startup ({command}).",
  passwordPlaceholder: "at least 12 characters",
  passwordAgain: "Confirm password",
  passwordTooShort: "The password must be at least 12 characters.",
  passwordMismatch: "The passwords don't match.",
  createAccount: "Create account",
  creatingAccount: "Creating…",
} as const;
