/** The 'ai' package is not used in the demo; lib/ai/*.ts only needs tool() to load. No model is called. */
export const tool = <T>(definition: T) => definition;
export function generateText(): never { throw new Error('No AI model in the GitHub Pages demo'); }
export const isStepCount = () => () => false;
