import { gatewayError } from './errors.js';

const MAX_COMMAND_TEXT = 64 * 1024;
const MAX_HELP_TEXT = 64 * 1024;
const CONTENT_CAPABILITIES = Object.freeze([
  'profile',
  'search',
  'playlists',
  'playlistDetails',
  'likedSongs',
  'recommendations',
  'lyrics',
  'artwork',
  'trackMetadata',
  'albumMetadata',
  'artistMetadata',
  'playback',
  'audioQuality',
]);

const OPERATION_DESCRIPTORS = Object.freeze([
  Object.freeze({
    operation: 'search',
    command: 'search',
    capability: 'search',
    usage: /^Usage:\s+ncm-cli\s+search\s+song\s+--keyword\s+<text>\s+--output\s+json\s*$/m,
    args: Object.freeze(['search', 'song']),
  }),
  Object.freeze({
    operation: 'getPlaylists',
    command: 'playlist',
    capability: 'playlists',
    usage: /^Usage:\s+ncm-cli\s+playlist\s+list\s+--limit\s+<number>\s+--offset\s+<number>\s+--output\s+json\s*$/m,
    args: Object.freeze(['playlist', 'list']),
  }),
  Object.freeze({
    operation: 'getRecommendations',
    command: 'recommend',
    capability: 'recommendations',
    usage: /^Usage:\s+ncm-cli\s+recommend\s+daily\s+--output\s+json\s*$/m,
    args: Object.freeze(['recommend', 'daily']),
  }),
]);
const INSPECTABLE_CONTENT_COMMANDS = Object.freeze([
  'album',
  'history',
  'like',
  'liked',
  'lyric',
  'play',
  'playlist',
  'profile',
  'recommend',
  'search',
  'song',
  'track',
  'user',
]);

function invalidContract() {
  return gatewayError('CLI_CONTRACT_INVALID', 502, 'The official NetEase CLI command contract is invalid');
}

function boundedText(value, maximum) {
  const text = String(value ?? '').replace(/\r\n?/g, '\n');
  if (text.length > maximum || /[\u0000\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
    throw invalidContract();
  }
  return text;
}

function commandNames(value) {
  const text = boundedText(value, MAX_COMMAND_TEXT);
  const names = [];
  const seen = new Set();
  for (const rawLine of text.split('\n')) {
    if (!rawLine.trim() || /^\s/.test(rawLine)) continue;
    const match = rawLine.match(/^([a-z][a-z0-9-]{0,63})(?:\s|$)/);
    if (!match) continue;
    if (seen.has(match[1])) throw invalidContract();
    seen.add(match[1]);
    names.push(match[1]);
  }
  return names;
}

function helpMap(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return Object.freeze({});
  const result = {};
  for (const [name, help] of Object.entries(value)) {
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(name)) throw invalidContract();
    result[name] = boundedText(help, MAX_HELP_TEXT);
  }
  return Object.freeze(result);
}

export function parseOfficialContentContract(input = {}) {
  const names = commandNames(input.commandsText);
  const observed = new Set(names);
  const help = helpMap(input.helpTextByCommand);
  const capabilities = Object.fromEntries(CONTENT_CAPABILITIES.map((name) => [name, false]));
  const operations = {};

  for (const descriptor of OPERATION_DESCRIPTORS) {
    if (!observed.has(descriptor.command)) continue;
    const usage = help[descriptor.command] || '';
    if (!descriptor.usage.test(usage)) continue;
    capabilities[descriptor.capability] = true;
    operations[descriptor.operation] = Object.freeze({
      command: descriptor.command,
      args: descriptor.args,
      output: 'json',
    });
  }

  return Object.freeze({
    commandNames: Object.freeze(names.slice()),
    capabilities: Object.freeze(capabilities),
    operations: Object.freeze(operations),
  });
}

export function inspectableOfficialContentCommands(value) {
  const allowed = new Set(INSPECTABLE_CONTENT_COMMANDS);
  return Object.freeze(commandNames(value).filter((name) => allowed.has(name)));
}
