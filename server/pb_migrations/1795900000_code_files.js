/// <reference path="../pb_data/types.d.ts" />
// An attachment can be a code or text file (a .ts, a .json, a .md, a Dockerfile: packages/core/src/code-files.ts says which by
// name). PocketBase checks the type it sniffs from the bytes (gabriel-vasile/mimetype), never the name, and most source
// sniffs as `text/plain` (already allowed for drawings); these are the other text types it reads off a file's content: a
// shebang, an XML or HTML head, valid JSON, delimited rows. Binary content still matches none, so a `.ts` that isn't text is
// refused. An HTML file is safe to keep: PocketBase serves every one of these as a download under a sandboxing CSP.
const IMAGES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const DRAWING = ["application/json", "text/plain", "text/plain; charset=utf-8"];
const CODE = [
  "text/javascript", "text/x-python", "text/x-ruby", "text/x-perl", "text/x-php", "text/x-lua", "text/x-tcl", "text/x-shellscript",
  "text/xml", "application/rss+xml", "application/atom+xml", "application/xhtml+xml", "text/html",
  "application/geo+json", "application/x-ndjson", "text/csv", "text/tab-separated-values",
];

/** The attachments' file field with these mime types (its size limit as it is). */
function allow(app, mimeTypes) {
  const c = app.findCollectionByNameOrId("attachments");
  c.fields.getByName("file").mimeTypes = mimeTypes;
  app.save(c);
}

migrate(
  (app) => allow(app, [...IMAGES, "application/pdf", ...DRAWING, ...CODE]),
  (app) => allow(app, [...IMAGES, "application/pdf", ...DRAWING]),
);
