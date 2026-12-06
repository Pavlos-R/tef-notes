/// <reference path="../pb_data/types.d.ts" />
// A note no longer carries a colour of its own: its tile inherits the colour of its tags (first coloured tag, with the
// active lens's tag winning when one is on). Strip any `color:` frontmatter line from existing notes (bumping `rev` so
// offline clients pull the cleaned text) and drop the `notes.color` column. Tag definitions keep `tags.color`.
// One-way: the down step brings the empty `color` field back, not the stripped lines.
migrate((app) => {
  const stripColor = (text) => {
    const m = /^\uFEFF?---[ \t]*(\r?\n)/.exec(text);
    if (!m) return text;
    const head = m[0].length, eol = m[1], lines = [];
    let end = -1;
    for (let at = head; ;) {
      const nl = text.indexOf("\n", at);
      const line = text.slice(at, nl < 0 ? text.length : nl).replace(/\r$/, "");
      if (/^(---|\.\.\.)[ \t]*$/.test(line)) { end = at; break; }
      if (nl < 0) return text;
      lines.push(line);
      at = nl + 1;
    }
    const kept = [];
    let skipping = false, changed = false;
    for (const l of lines) {
      const k = /^([A-Za-z_][\w-]*)[ \t]*:/.exec(l);
      if (k) {
        skipping = k[1] === "color";
        if (skipping) { changed = true; continue; }
      } else if (skipping && /^([ \t]|-)/.test(l)) {
        continue;
      } else {
        skipping = false;
      }
      kept.push(l);
    }
    if (!changed) return text;
    return text.slice(0, head) + kept.map((l) => l + eol).join("") + text.slice(end);
  };

  const rows = arrayOf(new DynamicModel({ id: "", text: "" }));
  app.db().newQuery("SELECT id, CAST(IFNULL(text, '') AS TEXT) AS text FROM notes").all(rows);
  for (const r of rows) {
    const next = stripColor(r.text);
    if (next === r.text) continue;
    app.db().newQuery("UPDATE notes SET text = {:text}, rev = rev + 1 WHERE id = {:id}")
      .bind({ text: next, id: r.id }).execute();
  }

  const notes = app.findCollectionByNameOrId("notes");
  notes.fields.removeByName("color");
  app.save(notes);
}, (app) => {
  const notes = app.findCollectionByNameOrId("notes");
  notes.fields.add(new SelectField({
    name: "color", maxSelect: 1,
    values: ["yellow", "orange", "red", "pink", "purple", "blue", "teal", "green", "gray"],
  }));
  app.save(notes);
});
