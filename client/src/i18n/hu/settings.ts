import type { Dict } from "..";

export const settings: Dict["settings"] = {
  title: "Beállítások",
  signedInAs: "Belépve:",
  authOff: "Az auth ki van kapcsolva (CAIRN_AUTH=off).",
  signOut: "Kilépés",

  // Tabs
  tabGeneral: "Általános",
  tabBoard: "Tábla",
  tabTokens: "API tokenek",
  tabDevices: "Eszközök",
  tabPassword: "Jelszó",
  tabMcp: "MCP",

  // General
  language: "Nyelv",
  languageHint: "Azonnal érvényes, és ez a böngésző megjegyzi.",

  // Reminders
  remindersTitle: "Emlékeztetők és határidők",
  remindersHint: "Ami esedékes, arra a Cairnben felugró jelzés és az agentjeid is figyelmeztetnek. A határidő már előző nap szól.",
  reminderHour: "Hány órától szóljon",
  timeZone: "Időzóna: {zone}",
  useOwnZone: "Legyen {zone}",

  // Copy box
  copied: "Vágólapra másolva",
  copyFailed: "Nem sikerült másolni, jelöld ki kézzel",

  // Password
  passwordTitle: "Jelszó",
  passwordHint: "Csere után minden más eszközön újra be kell lépni.",
  passwordTooShort: "Az új jelszó legalább 12 karakter legyen.",
  passwordMismatch: "A két új jelszó nem egyezik.",
  passwordChanged: "Jelszó módosítva",
  passwordChangedRevoked: "Jelszó módosítva, {count} másik eszköz kiléptetve",
  currentPassword: "Jelenlegi jelszó",
  newPassword: "Új jelszó",
  newPasswordPlaceholder: "legalább 12 karakter",
  newPasswordAgain: "Új jelszó újra",
  changePassword: "Jelszó cseréje",

  // Devices
  devicesTitle: "Bejelentkezett eszközök",
  devicesHint: "Egy munkamenet 30 napig él, és 7 nap tétlenség után magától lejár.",
  unknownDevice: "Ismeretlen eszköz",
  thisDevice: "ez az eszköz",
  lastSeen: "Utoljára {ago} · belépve {date}",
  signOutDevice: "Kiléptetés",
  deviceSignedOut: "Eszköz kiléptetve",
  devicesSignedOut: "{count} eszköz kiléptetve",
  signOutOthers: "Összes többi eszköz kiléptetése ({count})",

  // Tokens
  tokensTitle: "API tokenek (MCP)",
  tokensHint:
    "Claude és a szkriptek ezzel érik el a Cairnt. A böngészős belépés az MCP-hez nem elég. A token neve lesz a szerző a naplóban.",
  freshToken: "{name}: másold ki most, később nem jelenik meg újra.",
  snippetClaudeCode: "Claude Code (terminál, a saját gépeden)",
  snippetHermes: "Hermes (~/.hermes/config.yaml, az mcp_servers: alá)",
  tokenTip:
    "Tipp: agentenként külön tokent hozz létre (pl. claude-laptop, codex-mac, hermes), a token neve lesz a szerző a naplóban, és egyenként visszavonható.",
  copiedIt: "Kimásoltam",
  tokenName: "Név",
  expiry: "Lejárat",
  expiryNever: "Soha",
  expiry30: "30 nap",
  expiry90: "90 nap",
  expiry365: "1 év",
  newToken: "Új token",
  noTokens: "Még nincs token.",
  expired: "lejárt",
  usedAgo: "Használva {ago}",
  neverUsed: "Még nem használták",
  tokenCreated: "létrehozva {date}",
  tokenExpires: "lejár {date}",
  revoke: "Visszavonás",
  revoked: "{name} visszavonva",
  revokeTitle: "{name} visszavonása?",
  revokeMessage: "Ami ezt a tokent használja (például a Claude MCP), azonnal elveszti a hozzáférést.",

  // Board
  tagsTitle: "Címkék",
  tagsHint:
    "Kikapcsolva a címkék nem látszanak a táblán, a jegyeken és a szűrőkben, és az agentek sem tudnak címkét adni. A meglévő címkék nem törlődnek.",
  tagsOn: "Címkék bekapcsolva",
  tagsOff: "Címkék kikapcsolva",
  saved: "Mentve",
  columnWidth: "Oszlopszélesség",
  columnWidthHint:
    "Mind kiférjen: az összes oszlop egy képernyőn, keskenyebben. Automatikus: kényelmes szélességű oszlopok, ami nem fér ki, oldalra görgethető. Számmal: ennyi oszlop látszik egyszerre, a többi oldalra lapozható (Shift+görgő, touchpad vagy a nyilak). Mobilon mindig egy oszlop látszik.",
  columnsFit: "Mind kiférjen",
  columnsAuto: "Automatikus (görgethető)",
  columnsSix: "6 oszlop egy képernyőn",
  daysOutOfRange: "A napok száma 1 és 365 között lehet.",
  autoArchiveTitle: "Done automatikus archiválása",
  autoArchiveHint:
    "A Done oszlopban ennyi napja álló jegy magától átkerül az Archív fülre. Onnan bármikor visszahozható, semmi nem törlődik.",
  days: "Napok száma",
  columnsTitle: "Oszlopok",
  columnsHint:
    "Kanban: a Backlog a majd egyszer lista, a Todo az, amit tényleg megcsinálsz. Az oszlopok a git-release munkafolyamatot követik: feature ág, dev, release ág, main. Az agentek ugyanezeket a neveket használják.",
  archiveTabNote: "(Archív fül)",
  backlogTabNote: "(Backlog fül, nem oszlop)",

  // Auth off
  authOffTitle: "Auth kikapcsolva",
  authOffHint:
    "Bárki, aki eléri a szervert, látja és írja a jegyeket. Csak localhoston vagy zárt hálózaton futtasd így. Bekapcsolás: CAIRN_AUTH=on, majd újraindítás.",
  mcpWithoutToken: "MCP bekötése token nélkül:",

  // Unsaved changes
  unsavedTitle: "Mentetlen módosítás",
  unsavedMessage: "A Tábla beállításait nem mentetted. Elveted a módosítást?",
  discard: "Elvetés",
};
