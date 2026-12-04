import type { Dict } from "..";

export const board: Dict["board"] = {
  // Tabs and toolbar
  tabBoard: "Tábla",
  tabBacklog: "Backlog",
  tabArchive: "Archív",
  addBacklog: "+ Backlogba",
  addTodo: "+ Todo",

  // Empty states
  noProjects: "Még nincs projekt. Az Áttekintésen hozhatsz létre egyet.",
  emptyBacklog:
    "Üres a backlog. Ide kerülnek a majd egyszer dolgok, innen húzod át őket a Todo-ba (a jegy státuszának átállításával).",
  emptyArchive:
    "Itt lesznek a {count} napnál régebben Done jegyek és a Dropped jegyek. A napok száma a Beállítások > Tábla alatt állítható.",

  // FilterBar
  filterByTag: "Címkék szerinti szűrés",
  tags: "Címkék",
  searchPlaceholder: "Keresés vagy kulcs ( / )",
  clearFilters: "Szűrők törlése",

  // TicketColumn
  wipLimit: "WIP-limit: {limit}",
  emptyColumn: "Üres",

  // TicketCard
  subtasks: "Alfeladatok",
  logEntries: "Napló-bejegyzések",
  lastChange: "Utolsó változás",

  // BoardScroller
  prevColumns: "Előző oszlopok",
  nextColumns: "Következő oszlopok",
  columns: "Oszlopok",
};
