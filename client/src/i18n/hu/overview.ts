import type { Dict } from "..";

export const overview: Dict["overview"] = {
  // ProjectCard
  noActivity: "Még nincs aktivitás",
  daysIdle: "{count} napja nem nyúltál hozzá",
  openCount: "{count} nyitott",
  inProgressCount: "{count} folyamatban",
  blockedCount: "{count} blokkolva",
  urgentCount: "{count} sürgős",
  handoff: "Projektjegyzet",
  noHandoff: "Nincs még projektjegyzet.",

  // Empty state (no projects)
  getStarted: "Kezdjük",
  getStartedText:
    "Vegyél fel egy projektet a repó útvonalával. A jegyei {example} formában kapnak azonosítót, és Claude az MCP-n keresztül a mappából felismeri, melyik projekten dolgozik.",
  exampleKey: "KULCS-0001",
  firstProject: "+ Első projekt",

  // Overview header and sidebar
  title: "Hol tartok?",
  projectCount: "{count} projekt",
  sortRecent: "Legutóbbi",
  sortStale: "Elhanyagolt",
  addProject: "+ Projekt",
  needsAttention: "Figyelj rá",
  log: "Napló",
  viewAll: "Mind →",

  // Log page
  logIntro: "Minden, ami történt: jegyzetek, döntések, összefoglalók, commitok, projektjegyzetek.",
  includeStatus: "Státuszváltások is",

  // ActivityList
  emptyLog: "Még üres a napló.",
};
