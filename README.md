# @sailfish/sb3fix

Fix corrupted Scratch 3 projects.

`@sailfish/sb3fix` repairs the parts of `project.json` / `sprite.json` that make
Scratch-compatible runtimes refuse to load a project: variables and lists with
values they can't understand, costumes and sounds with invalid formats, broken
compressed block references, missing or duplicated stages, invalid sprite
properties, spork migration leftovers, monitors from unknown extensions, and
more.

## API

Install with:

```bash
bun add @sailfish/sb3fix
```

Then use it from any ESM runtime:

```ts
import * as sb3fix from '@sailfish/sb3fix';

// Fix a .sb3 or .sprite3 with sb3fix.fixZip()
// Input can be an ArrayBuffer, Uint8Array, Blob, File, or Node.js Buffer.
// Output will be Uint8Array.
// This method returns a Promise. If there is an error, that promise will reject.
const brokenZip = await Bun.file('your-broken-project.sb3').bytes();
const fixedZip = await sb3fix.fixZip(brokenZip);

// Fix just a project.json or sprite.json with sb3fix.fixJSON()
// Input can be a parsed project.json object or a parsed sprite.json object or a string.
// If the input is an object, that object will be modified in-place instead of being copied.
// Output will be a parsed project.json object or a parsed sprite.json object depending on input.
// This method is NOT async. If there is an error, a plain JavaScript error will be thrown.
const brokenJSON = await Bun.file('your-broken-project.json').text();
const fixedJSON = sb3fix.fixJSON(brokenJSON);

// sb3fix is deterministic. The same input will always give the same output, bit-for-bit.
```

Both sb3fix methods take an optional options object:

```ts
const options = {
  // While sb3fix runs, it'll log what it's doing and what it fixed. You can monitor
  // those using this callback. These messages are primarily a debugging tool, so the
  // exact output is not stable and may change without warning.
  logCallback: (message: string) => {
    console.log(message);
  },

  // Different runtimes support different features. A project that is invalid for one
  // runtime might be valid for another. This lets you control which runtime sb3fix
  // targets. Values: 'scratch' (default), 'turbowarp'.
  // ('turbowarp' is the compatibility profile that allows non-scalar variables; the
  // name is kept for API compatibility with existing callers.)
  platform: 'scratch' as const
};

await sb3fix.fixZip(brokenZip, options);
sb3fix.fixJSON(brokenJSON, options);
```

The exported API is `fixJSON`, `fixZip` and `platforms`, matching previous
releases of `@sailfish/sb3fix`.

## Development

```bash
bun install
bun run typecheck   # tsc --noEmit
bun run test        # vitest run
bun run test:watch  # vitest
```

Tests live in `test/**/*.test.ts` and are plain unit tests; there is no snapshot
harness and no browser bundle build.

This package ships TypeScript source: `src/index.ts` is both the runtime entry
point and the type entry point, so consumers transpile it with their own
toolchain (Vite, Node's native type stripping, Bun) instead of receiving a stale
prebuilt bundle.

## License

Copyright (C) 2023-2025 Thomas Weber

This Source Code Form is subject to the terms of the Mozilla Public
License, v. 2.0. If a copy of the MPL was not distributed with this
file, You can obtain one at https://mozilla.org/MPL/2.0/.
