'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const test = require('node:test');

const moduleUrl = pathToFileURL(path.resolve(__dirname, '../chrome-extension-src/captions/language-detection.mjs')).href;

test('detects Mandarin from Whisper language-token prediction before transcription', async () => {
  const calls = [];
  const transcriber = {
    async processor(audio) {
      assert.equal(audio.length, 4);
      return { input_features: { sentinel: 'features' } };
    },
    model: {
      generation_config: {
        decoder_start_token_id: 50258,
        lang_to_id: { '<|en|>': 50259, '<|zh|>': 50260 },
      },
      async generate(options) {
        calls.push(options);
        return { tolist() { return [[50258n, 50260n]]; } };
      },
    },
  };
  const { detectSupportedWhisperLanguage } = await import(moduleUrl);

  const language = await detectSupportedWhisperLanguage(transcriber, new Float32Array(4));

  assert.equal(language, 'zh');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].decoder_input_ids, [50258]);
  assert.equal(calls[0].max_new_tokens, 1);
  assert.deepEqual(calls[0].inputs, { sentinel: 'features' });
});

test('detects English and safely defaults unsupported language tokens to English', async () => {
  const { detectSupportedWhisperLanguage } = await import(moduleUrl);
  async function detect(token) {
    return detectSupportedWhisperLanguage({
      async processor() { return { input_features: {} }; },
      model: {
        generation_config: {
          decoder_start_token_id: 50258,
          lang_to_id: { '<|en|>': 50259, '<|zh|>': 50260 },
        },
        async generate() { return { tolist() { return [[50258n, BigInt(token)]]; } }; },
      },
    }, new Float32Array([0]));
  }

  assert.equal(await detect(50259), 'en');
  assert.equal(await detect(50365), 'en');
});
