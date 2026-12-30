export async function detectSupportedWhisperLanguage(transcriber, audio) {
  const generationConfig = transcriber && transcriber.model && transcriber.model.generation_config || {};
  const startToken = Number(generationConfig.decoder_start_token_id);
  const languageTokens = generationConfig.lang_to_id || {};
  const englishToken = Number(languageTokens['<|en|>']);
  const mandarinToken = Number(languageTokens['<|zh|>']);
  if (!Number.isFinite(startToken) || !Number.isFinite(englishToken) || !Number.isFinite(mandarinToken)) {
    throw new Error('CAPTION_LANGUAGE_TOKENS_MISSING');
  }

  const processed = await transcriber.processor(audio);
  try {
    const sequences = await transcriber.model.generate({
      inputs: processed.input_features,
      decoder_input_ids: [startToken],
      max_new_tokens: 1,
      do_sample: false,
    });
    const rows = sequences && typeof sequences.tolist === 'function' ? sequences.tolist() : [];
    const firstRow = Array.isArray(rows) ? rows[0] : null;
    const predictedToken = Number(firstRow && firstRow[firstRow.length - 1]);
    return predictedToken === mandarinToken ? 'zh' : 'en';
  } finally {
    if (processed && processed.input_features && typeof processed.input_features.dispose === 'function') {
      processed.input_features.dispose();
    }
  }
}
