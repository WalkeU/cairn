import type { Dict } from "..";

export const project: Dict["project"] = {
  // ProjectModal
  settingsTitle: "{key} beállításai",
  newProject: "Új projekt",
  checkFields: "Ellenőrizd a mezőket: a kulcs 2-16 karakter (A-Z, 0-9), a név kötelező.",
  key: "Kulcs (jegy-előtag)",
  keyHint: "Jegyek: {key}-0001. Később nem módosítható.",
  keyFallback: "KULCS",
  name: "Név",
  remotes: "Git remote-ok",
  remotesHint:
    "Soronként egy (https, ssh vagy röviden tulajdonos/repó). Ebből ismeri fel az agent a projektet bármelyik gépen, mappában vagy worktree-ben (git remote get-url origin).",
  description: "Leírás",
  color: "Szín",

  // ProjectPage
  notFound: "Nincs ilyen projekt: {key}.",
  handoffSaved: "Hol tartok jegyzet mentve",
  nextTicket: "következő jegy: {key}",
  archived: "ARCHIVÁLT",
  generalHintBefore: "Általános projekt: az agentek a",
  generalHintAfter: " projekttel érik el, és minden repó állapotában látszanak a nyitott jegyei.",
  noRemote: "Nincs git remote: az agentek csak a kulccsal találják meg.",
  board: "Tábla",
  settings: "Beállítások",
  restore: "Visszaállítás",
  archive: "Archiválás",
  newTicketHere: "+ Jegy ide",
  handoff: "Hol tartok",
  handoffSubtitle: "hol tartok, mi a következő lépés",
  handoffPlaceholder: "Mit csináltam:\nHol álltam meg:\nKövetkező lépés:\nFigyelni:",
  saveShortcut: "Mentés (Ctrl+Enter)",
  handoffEmpty: "Még üres. Írd le a munkamenet végén, vagy kérd meg Claude-ot (set_handoff).",
  todoTop: "Todo, legfontosabbak ({count})",
  backlogTop: "Backlog, legfontosabbak ({count})",
  todoEmpty: "Üres a Todo.",
  recentlyDone: "Nemrég Done",
  log: "Napló",
  notePlaceholder: "Projekt-szintű jegyzet…",
  logSubmit: "Naplózás",
};
