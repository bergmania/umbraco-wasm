// Umbraco.Community.AI.BrowserProvider 1.0.0 sends the system prompt in an option that Chrome has replaced.
// Chrome ignores the old option without an error, so profiles would lose their instructions.
export const onInit = () => {
  if (typeof LanguageModel === 'undefined') return;
  const create = LanguageModel.create.bind(LanguageModel);
  LanguageModel.create = ({ systemPrompt, ...options } = {}) =>
    create(systemPrompt ? { ...options, initialPrompts: [{ role: 'system', content: systemPrompt }] } : options);
};
