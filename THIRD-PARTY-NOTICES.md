# Third-Party Notices

This extension bundles the following third-party packages into `dist/extension.js`.
Their license texts are preserved in the bundled output (`legalComments: 'eof'` in `esbuild.js`).

| Package | Version | License | Copyright / Notes |
| --- | --- | --- | --- |
| [sql-formatter](https://www.npmjs.com/package/sql-formatter) | 15.10.1 | MIT | Copyright (c) 2017-2020 ZeroTurnaround LLC; 2020-2024 Rene Saarsoo |
| [node-sql-parser](https://www.npmjs.com/package/node-sql-parser) | 5.4.0 | Apache-2.0 | Copyright (c) 2017-2024 taozhi8833998 |
| [big-integer](https://www.npmjs.com/package/big-integer) | 1.6.x | Unlicense | Transitive dependency of node-sql-parser |

## License references

- MIT: <https://opensource.org/license/mit>
- Apache-2.0: <https://www.apache.org/licenses/LICENSE-2.0>
- Unlicense: <https://unlicense.org/>

The full license files of the dependencies are available in their published npm packages
(`node_modules/<package>/LICENSE`) and are included in this repository's `node_modules`
after `npm install`. When distributing the packaged extension, these notices are included
in the bundled output and in this file.
