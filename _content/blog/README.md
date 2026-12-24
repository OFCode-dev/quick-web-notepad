# Blog posts

- `<slug>.json`: a post in the language it was written in.
- `<lang>/<slug>.json`: a translation. Same fields, plus `"group"`: the slug of the original post.

Rules for a translation:

- `slug`: lowercase ASCII words from the phrase people search for in that language (romanised), at most 70 characters.
- `image.file` stays the same, `image.alt` is translated.
- Internal links stay as they are in the original (`/`, `/about.html`, `/blog/<slug>/`). The build sends them to the reader's language where that page exists. `/markdown-viewer/` has one address for every language.
- `title` at most 70 characters and `description` 110 to 165; for zh, ja and ko at most 45, and 50 to 90.
- Code, commands, numbers, keyboard shortcuts and source addresses match the original. Example files in code blocks stay in English.
- `"review": {"open": [...]}` lists what a reviewer still has to settle. It is not published.

`node _tools/build-locales.mjs` builds the pages; `--check` reports what is wrong or out of date.
