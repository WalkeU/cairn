import { db } from "../db";

export interface Tag {
  id: number;
  name: string;
  color: string;
}

export const tagsRepo = {
  list(): Tag[] {
    return db.prepare("SELECT id, name, color FROM tags ORDER BY name ASC").all() as Tag[];
  },

  findById(id: number): Tag | undefined {
    return db.prepare("SELECT id, name, color FROM tags WHERE id = ?").get(id) as Tag | undefined;
  },

  findByName(name: string): Tag | undefined {
    return db
      .prepare("SELECT id, name, color FROM tags WHERE lower(name) = lower(?)")
      .get(name.trim()) as Tag | undefined;
  },

  create(name: string, color: string): Tag {
    const info = db.prepare("INSERT INTO tags (name, color) VALUES (?, ?)").run(name.trim(), color);
    return this.findById(info.lastInsertRowid as number)!;
  },

  remove(id: number) {
    db.prepare("DELETE FROM tags WHERE id = ?").run(id);
  },

  listForTickets(ticketIds: number[]): Map<number, Tag[]> {
    const result = new Map<number, Tag[]>();
    if (ticketIds.length === 0) return result;
    const placeholders = ticketIds.map(() => "?").join(",");
    const rows = db
      .prepare(
        `SELECT tt.ticket_id AS ticketId, t.id, t.name, t.color
         FROM ticket_tags tt JOIN tags t ON t.id = tt.tag_id
         WHERE tt.ticket_id IN (${placeholders})
         ORDER BY t.name ASC`
      )
      .all(...ticketIds) as (Tag & { ticketId: number })[];
    for (const { ticketId, ...tag } of rows) {
      if (!result.has(ticketId)) result.set(ticketId, []);
      result.get(ticketId)!.push(tag);
    }
    return result;
  },

  setTicketTags(ticketId: number, tagIds: number[]) {
    const del = db.prepare("DELETE FROM ticket_tags WHERE ticket_id = ?");
    const ins = db.prepare("INSERT OR IGNORE INTO ticket_tags (ticket_id, tag_id) VALUES (?, ?)");
    db.transaction((ids: number[]) => {
      del.run(ticketId);
      for (const tagId of ids) ins.run(ticketId, tagId);
    })(tagIds);
  },
};
