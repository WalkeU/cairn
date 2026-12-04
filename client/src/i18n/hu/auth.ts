import type { Dict } from "..";

export const auth: Dict["auth"] = {
  tagline: "Trail markers for all your repos.",
  language: "Nyelv",
  show: "Mutat",
  hide: "Elrejt",
  username: "Felhasználónév",
  password: "Jelszó",

  // LoginScreen
  sessionExpired: "A munkamenet lejárt, lépj be újra.",
  signIn: "Belépés",
  signingIn: "Belépés…",

  // SetupScreen
  setupSubtitle: "Első indítás: hozd létre a fiókodat.",
  setupCode: "Beállító kód",
  setupCodeHint: "A szerver indításkor kiírja a naplóba ({command}).",
  passwordPlaceholder: "legalább 12 karakter",
  passwordAgain: "Jelszó újra",
  passwordTooShort: "A jelszó legalább 12 karakter legyen.",
  passwordMismatch: "A két jelszó nem egyezik.",
  createAccount: "Fiók létrehozása",
  creatingAccount: "Létrehozás…",
};
