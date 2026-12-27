import { common } from "./common";
import { errors } from "./errors";
import { layout } from "./layout";
import { auth } from "./auth";
import { board } from "./board";
import { overview } from "./overview";
import { ticket } from "./ticket";
import { project } from "./project";
import { settings } from "./settings";
import { stats } from "./stats";
import { schedule } from "./schedule";

export const en = { common, errors, layout, auth, board, overview, ticket, project, settings, stats, schedule } as const;
