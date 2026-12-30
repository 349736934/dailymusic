'use strict';

// The official CLI is launched as a child process. Vercel's file tracer cannot
// see the CLI's obfuscated runtime imports from that process boundary, so keep
// its pinned production dependency entry points explicit and traceable here.
// Nothing from this module is executed by the gateway request path.
module.exports = Object.freeze([
  require.resolve('@music163/ncm-cli/dist/index.js'),
  require.resolve('@clack/prompts'),
  require.resolve('build'),
  require.resolve('commander'),
  require.resolve('dotenv'),
  require.resolve('ffprobe-static'),
  require.resolve('fluent-ffmpeg'),
  require.resolve('image-size'),
  require.resolve('json-bigint'),
  require.resolve('node-fetch'),
  require.resolve('qrcode-terminal'),
  require.resolve('run/package.json'),
  require.resolve('semver'),
  require.resolve('winston'),
  require.resolve('zod'),
]);
