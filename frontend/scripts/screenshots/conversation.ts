/** A made-up Claude Code session in the Lumen project, for the agent view's screenshot. */
const T = (m: number) => new Date(Date.now() - (6 - m) * 60_000).toISOString();
let k = 0;
const msg = (role: 'user' | 'assistant', parts: unknown[], m: number) => ({ id: `m${++k}`, uuid: `u${k}`, role, timestamp: T(m), parts, isSidechain: false });
const call = (toolId: string, name: string, input: unknown) => ({ type: 'tool-call', toolId, name, input });
const result = (toolId: string, output: string, isError = false) => ({ type: 'tool-result', toolId, output, isError });

export const CONVERSATION = [
  msg('user', [{ type: 'text', text: 'Add a "Favorites" album that collects every starred photo, and show it first in the album list.' }], 0),
  msg(
    'assistant',
    [
      { type: 'text', text: "I'll look at how albums and stars are stored first." },
      call('t1', 'TodoWrite', {
        todos: [
          { content: 'Read the album and star models', status: 'completed', activeForm: 'Reading the models' },
          { content: 'Add a virtual Favorites album to the API', status: 'completed', activeForm: 'Adding the Favorites album' },
          { content: 'List it first in the album grid', status: 'completed', activeForm: 'Ordering the album grid' },
          { content: 'Run the API tests', status: 'completed', activeForm: 'Running the tests' },
        ],
      }),
      result('t1', 'Todos have been modified successfully.'),
      call('t2', 'Read', { file_path: '/Users/demo/dev/lumen/api/albums/albums.go' }),
      result('t2', 'package albums\n\n// Album is a named set of photos.\ntype Album struct { … }'),
      call('t3', 'Grep', { pattern: 'Starred', path: 'api' }),
      result('t3', 'api/photos/photo.go:14:\tStarred bool\napi/photos/query.go:31:func Starred(db *sql.DB, owner string) ([]Photo, error) {'),
      call('t4', 'Edit', {
        file_path: '/Users/demo/dev/lumen/api/albums/albums.go',
        old_string: 'func List(db *sql.DB, owner string) ([]Album, error) {\n\treturn query(db, owner)\n}',
        new_string:
          'func List(db *sql.DB, owner string) ([]Album, error) {\n\talbums, err := query(db, owner)\n\tif err != nil {\n\t\treturn nil, err\n\t}\n\t// Favorites: every starred photo, always first.\n\tfav := Album{ID: "favorites", Name: "Favorites", Virtual: true}\n\treturn append([]Album{fav}, albums...), nil\n}',
      }),
      result('t4', 'The file has been updated.'),
      call('t5', 'Bash', { command: 'go test ./api/...', description: 'Run the API tests' }),
      result('t5', 'ok  \tlumen/api/albums\t0.214s\nok  \tlumen/api/photos\t0.188s\nok  \tlumen/api/timeline\t0.097s'),
      {
        type: 'text',
        text: [
          'Done — **Favorites** is now a virtual album: it holds no copy of the photos, it is filled from the starred ones each time it is listed.',
          '',
          '| Where | What changed |',
          '|---|---|',
          '| `api/albums/albums.go` | `List` puts the Favorites album first |',
          '| `api/albums/photos.go` | its photos are the starred ones |',
          '| `web/src/albums/AlbumGrid.tsx` | a star badge on its cover |',
          '',
          'All API tests pass, `api/albums/albums_test.go` included (see also [the README](README.md)). To try it:',
          '',
          '```bash',
          'curl localhost:4100/api/albums | jq ".[0]"',
          '```',
        ].join('\n'),
      },
    ],
    2
  ),
];
