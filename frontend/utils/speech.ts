import * as Speech from 'expo-speech';

export function speakEnglish(text: string, rate = 0.9): void {
  if (!text || !text.trim()) return;
  try {
    Speech.stop();
    Speech.speak(text.trim(), {
      language: 'en-US',
      rate
    });
  } catch (err) {
    console.warn('Text-to-Speech failed:', err);
  }
}

export function stopSpeech(): void {
  try {
    Speech.stop();
  } catch {
    // ignore
  }
}
